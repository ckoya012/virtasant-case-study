"""Read infra/registry/helias.yaml (plus helias.local.yaml, if present) into a `Registry`,
rejecting names that would be invalid or ambiguous on any provider."""

import os
from pathlib import Path
from typing import Any

import yaml

from helias.registry import naming
from helias.registry.model import App, Channel, Department, Registry, Team, TeamEnv

REGISTRY_FILE = Path("registry") / "helias.yaml"
LOCAL_FILE = "helias.local.yaml"  # real account identifiers for this deployment; not in git

type Raw = dict[str, Any]


class RegistryError(ValueError):
    pass


def find_registry() -> Path:
    """HELIAS_REGISTRY, else registry/helias.yaml in the current directory or a parent
    (Pulumi runs each program from its project directory inside infra/)."""
    if override := os.environ.get("HELIAS_REGISTRY"):
        return Path(override)
    for base in (Path.cwd(), *Path.cwd().parents, *Path(__file__).resolve().parents):
        if (candidate := base / REGISTRY_FILE).is_file():
            return candidate
    raise RegistryError(f"can't find {REGISTRY_FILE}; set HELIAS_REGISTRY")


def infra_root() -> Path:
    """The infra/ directory: the one holding registry/helias.yaml."""
    return find_registry().resolve().parents[1]


def _check(cond: bool, message: str) -> None:
    if not cond:
        raise RegistryError(message)


def _check_slug(value: str, what: str) -> None:
    _check(bool(naming.SLUG_RE.match(value)), f"{what} {value!r}: lowercase letters, digits and single hyphens only")


def _date_or_none(raw: Raw, what: str) -> str | None:
    value = raw.get("effective_from")
    if value is None:
        return None
    _check(bool(naming.DATE_RE.match(str(value))), f"{what} must be YYYY-MM-DD")
    return str(value)


class _Loader:
    """Walks the department tree once, validating and collecting as it goes."""

    def __init__(self, reg: Registry) -> None:
        self.reg = reg
        self.models = set((reg.platform("aws").get("models") or {}).keys())
        # Department, team and short names share one namespace: Azure management
        # group IDs are unique across the tenant, and short names appear in keys.
        self.seen: dict[str, set[str]] = {"slug": set(), "app id": set(), "short name": set()}

    def unique(self, kind: str, value: str) -> None:
        _check(value not in self.seen[kind], f"{kind} {value!r} is used twice")
        self.seen[kind].add(value)

    def department(self, raw: Raw, parent: str | None) -> None:
        slug = raw["slug"]
        _check_slug(slug, "department")
        self.unique("slug", slug)
        self.reg.departments.append(Department(slug=slug, name=raw["name"], parent=parent))
        for sub in raw.get("sub_departments") or []:
            self.department(sub, slug)
        for t in raw.get("teams") or []:
            self.reg.teams.append(self.team(t, slug))

    def app(self, raw: Raw) -> App:
        app_id = raw["id"]
        _check(bool(naming.APP_ID_RE.match(app_id)), f"app id {app_id!r}: use app and 4 digits, e.g. app1234")
        self.unique("app id", app_id)
        _check_slug(raw["short_name"], "short name")
        self.unique("short name", raw["short_name"])
        try:
            channels = frozenset(Channel(c) for c in raw.get("channels") or ())
        except ValueError as err:
            raise RegistryError(f"{app_id}: {err}; use one of {[c.value for c in Channel]}") from err
        bedrock_models = tuple(raw.get("bedrock_models") or ())
        for m in bedrock_models:
            _check(m in self.models, f"{app_id}: bedrock model {m!r} isn't in platforms.aws.models")
        _check(
            Channel.BEDROCK not in channels or bool(bedrock_models), f"{app_id}: uses bedrock, so list bedrock_models"
        )
        since = str(raw.get("owner_since", ""))
        _check(bool(naming.DATE_RE.match(since)), f"{app_id}: owner_since must be YYYY-MM-DD")
        rotation = int(raw.get("key_rotation", 1))
        _check(1 <= rotation <= 99, f"{app_id}: key_rotation must be 1-99")
        return App(
            id=app_id,
            short_name=raw["short_name"],
            name=raw["name"],
            channels=channels,
            bedrock_models=bedrock_models,
            key_rotation=rotation,
            owner_since=since,
            effective_from=_date_or_none(raw, f"{app_id}: effective_from"),
            dummy_traffic=bool(raw.get("dummy_traffic", True)),
        )

    def team(self, raw: Raw, department: str) -> Team:
        cc = raw["cost_center"]
        _check(bool(naming.COST_CENTER_RE.match(cc)), f"cost center {cc!r}: use cc- and 4 digits, e.g. cc-4410")
        _check_slug(raw["slug"], "team")
        self.unique("slug", raw["slug"])
        team = Team(
            slug=raw["slug"],
            name=raw["name"],
            cost_center=cc,
            owner=raw.get("owner", ""),
            department=department,
            budgets={k: int(v) for k, v in (raw.get("monthly_budget_usd") or {}).items()},
            finance_budgets={k: int(v) for k, v in (raw.get("finance_budget_usd") or {}).items()},
            cloud_accounts=bool(raw.get("cloud_accounts", True)),
            apps=tuple(self.app(a) for a in raw.get("apps") or []),
            effective_from=_date_or_none(raw, f"team {raw['slug']}: effective_from"),
        )
        self.check_lengths(team)
        return team

    def check_lengths(self, team: Team) -> None:
        limit = naming.GCP_PROJECT_ID_MAX
        for env in self.reg.envs:
            te = TeamEnv(team, env)
            pid = self.reg.global_name(te.slug)
            _check(len(pid) <= limit, f"{pid!r} is longer than {limit} chars (GCP project ID)")
            for app in team.apps:
                key = te.key_name(app)
                _check(len(key) <= naming.AWS_IAM_USER_MAX, f"{key!r} is longer than {naming.AWS_IAM_USER_MAX} chars")
                if app.uses(Channel.GEMINI):
                    pid = self.reg.global_name(te.app_name(app))
                    _check(
                        len(pid) <= limit,
                        f"{pid!r} is longer than {limit} chars (GCP project ID); shorten the short name",
                    )


def _merge(base: Raw, local: Raw) -> Raw:
    """local over base: nested mappings merge key by key; any other value replaces."""
    out = dict(base)
    for key, value in local.items():
        out[key] = _merge(out[key], value) if isinstance(value, dict) and isinstance(out.get(key), dict) else value
    return out


def read_raw(path: Path | None = None) -> Raw:
    """helias.yaml, with helias.local.yaml (next to it, not in git) merged over it.

    helias.yaml describes the (fictional) company and is committed. helias.local.yaml holds
    this deployment's real account identifiers: AWS account and emails, the Azure billing
    scope, the GCP org and billing accounts, admin principals. See helias.local.example.yaml.
    """
    base_path = path or find_registry()
    raw: Raw = yaml.safe_load(base_path.read_text())
    local_path = base_path.with_name(LOCAL_FILE)
    if local_path.is_file():
        raw = _merge(raw, yaml.safe_load(local_path.read_text()) or {})
    return raw


def load(path: Path | None = None) -> Registry:
    raw = read_raw(path)
    envs = tuple(raw["envs"])
    for env in envs:
        _check_slug(env, "env")
    prefix = str(raw["org"]["prefix"])
    _check(
        bool(naming.PREFIX_RE.match(prefix)),
        f"prefix {prefix!r}: 1-5 lowercase letters or digits, starting with a letter",
    )

    reg = Registry(
        org_name=raw["org"]["name"],
        org_slug=raw["org"]["slug"],
        prefix=prefix,
        envs=envs,
        finance_email=(raw.get("alerts") or {}).get("finance", ""),
        platforms=raw.get("platforms") or {},
        dummy_traffic=raw.get("dummy_traffic") or {},
        attribution_scopes=list(raw.get("attribution_scopes") or []),
        protect_resources=bool(raw.get("protect_resources", True)),
        key_spend_limit_usd=int(raw.get("key_spend_limit_usd", 0)),
    )
    loader = _Loader(reg)
    for d in raw["departments"]:
        loader.department(d, None)
    return reg
