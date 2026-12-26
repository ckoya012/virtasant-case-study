"""The Helias org as typed objects: departments, teams, apps, team envs and API keys.

Follows "AWS, Azure and GCP account structure.png":

    Company -> Department -> Sub-department -> Team -> one env container per team

Everything is immutable. Build a `Registry` with `helias.registry.load()`.
"""

from dataclasses import dataclass, field
from enum import StrEnum
from typing import Any, Final, TypedDict

from helias.registry.naming import join

type Tags = dict[str, str]


class Channel(StrEnum):
    """How an app reaches a model. The registry lists these per app."""

    OPENAI = "openai"
    ANTHROPIC = "anthropic"
    GEMINI = "gemini"
    VERTEX = "vertex"
    AZURE_OPENAI = "azure-openai"
    BEDROCK = "bedrock"


# Direct AI APIs whose keys go in AWS Secrets Manager.
KEY_PROVIDERS: Final = (Channel.OPENAI, Channel.ANTHROPIC, Channel.GEMINI)

# One row of the lookup table that ties a key to its team and cost center.
# Functional form, because "from" is a Python keyword.
LookupRow = TypedDict(
    "LookupRow",
    {
        "provider": str,
        "provider_key_id": object,  # a string, or a Pulumi Output when the key is created in the same run
        "key_name": str,
        "app_id": str,
        "short_name": str,
        "cost_center": str,
        "team": str,
        "env": str,
        "from": str,
        "to": str | None,
    },
)


@dataclass(frozen=True, slots=True, kw_only=True)
class Department:
    """A department or sub-department: a blue grouping layer on the clouds."""

    slug: str
    name: str
    parent: str | None  # parent department slug, None at the top

    @property
    def node(self) -> str:
        """OU, management group or folder name: engineering."""
        return self.slug


@dataclass(frozen=True, slots=True, kw_only=True)
class App:
    id: str  # app5678: permanent, the join key in the lookup table
    short_name: str  # care-bot
    name: str
    channels: frozenset[Channel]
    bedrock_models: tuple[str, ...]
    key_rotation: int
    owner_since: str
    # When the app's current definition (owner team, name) took effect, if not the day the
    # registry change was deployed: dated attribution applies it from here (silver dim_app).
    effective_from: str | None = None
    # False for an app whose keys serve real traffic (the dashboard's chat): the scheduled dummy
    # traffic leaves its keys alone, so it neither spends their caps nor blurs their spend.
    dummy_traffic: bool = True

    def uses(self, channel: Channel) -> bool:
        return channel in self.channels


@dataclass(frozen=True, slots=True, kw_only=True)
class Team:
    slug: str
    name: str
    cost_center: str
    owner: str
    department: str  # slug of the department or sub-department it sits in
    budgets: dict[str, int]  # hard spend caps per env (monthly_budget_usd)
    apps: tuple[App, ...]
    # When the team's current definition (cost center, department, budget) took effect, if not
    # the day the registry change was deployed (silver dim_team_env).
    effective_from: str | None = None
    # What finance plans the team to spend per env (finance_budget_usd): the budget reports
    # compare against. Separate from the caps, which only stop runaway spend in the sample org.
    finance_budgets: dict[str, int] = field(default_factory=dict)
    # False for a team that only buys direct vendor APIs (OpenAI, Claude): no AWS account and no
    # GCP project per env (both are quota-limited); it keeps its OU, folder and management group.
    cloud_accounts: bool = True

    @property
    def node(self) -> str:
        """OU, management group or folder name: search."""
        return self.slug

    def uses(self, channel: Channel) -> bool:
        return any(a.uses(channel) for a in self.apps)

    def apps_for(self, channel: Channel) -> list[App]:
        return [a for a in self.apps if a.uses(channel)]


@dataclass(frozen=True, slots=True)
class TeamEnv:
    """One green box: a team in one env. Account, subscription, project or workspace."""

    team: Team
    env: str

    @property
    def slug(self) -> str:
        """storefront--prod"""
        return join(self.team.slug, self.env)

    @property
    def cost_center(self) -> str:
        return self.team.cost_center

    @property
    def monthly_budget_usd(self) -> int:
        """The hard cap on the env container and its keys."""
        return self.team.budgets.get(self.env, 0)

    @property
    def finance_budget_usd(self) -> int:
        """The planned monthly spend budget reports use; the cap if finance set none."""
        return self.team.finance_budgets.get(self.env) or self.monthly_budget_usd

    @property
    def tags(self) -> Tags:
        """Env container tags. Lowercase values, so they're also valid GCP labels."""
        return {"cost-center": self.cost_center, "team": self.team.slug, "env": self.env, "managed-by": "pulumi"}

    def app_name(self, app: App) -> str:
        """app2101--search--prod"""
        return join(app.id, app.short_name, self.env)

    def key_name(self, app: App) -> str:
        """app2101--search--prod--01"""
        return join(self.app_name(app), f"{app.key_rotation:02d}")

    def app_tags(self, app: App) -> Tags:
        """The three tags from the image, on everything that belongs to an app."""
        return {"cost-center": self.cost_center, "app-id": app.id, "env": self.env, "managed-by": "pulumi"}

    def lookup_row(self, app: App, provider: str, key_id: object = None) -> LookupRow:
        return {
            "provider": provider,
            "provider_key_id": key_id,
            "key_name": self.key_name(app),
            "app_id": app.id,
            "short_name": app.short_name,
            "cost_center": self.cost_center,
            "team": self.team.slug,
            "env": self.env,
            "from": app.owner_since,
            "to": None,
        }


@dataclass(frozen=True, slots=True, kw_only=True)
class ApiKey:
    """A direct-API key: one per app per env, stored in AWS Secrets Manager."""

    provider: Channel
    team_env: TeamEnv
    app: App

    @property
    def name(self) -> str:
        return self.team_env.key_name(self.app)

    @property
    def secret_name(self) -> str:
        """openai/app2101--search--prod--01"""
        return f"{self.provider}/{self.name}"


@dataclass(slots=True, kw_only=True)
class Registry:
    org_name: str
    org_slug: str
    prefix: str
    envs: tuple[str, ...]
    finance_email: str
    platforms: dict[str, dict[str, Any]]
    dummy_traffic: dict[str, Any]
    protect_resources: bool = True
    key_spend_limit_usd: int = 0  # hard monthly cap on every API key that supports one
    departments: list[Department] = field(default_factory=list)
    teams: list[Team] = field(default_factory=list)
    # Provider containers outside every team env that still belong to an app, e.g. a Claude
    # org's Default workspace used by the dashboard chat in development (helias.local.yaml only:
    # they are real IDs): {platform, scope_type, scope_id, team_env, app_id}.
    attribution_scopes: list[dict[str, str]] = field(default_factory=list)

    def global_name(self, name: str) -> str:
        """Only for names unique across every customer of a provider (GCP project
        IDs, Azure Foundry resources): storefront--prod -> hl--storefront--prod."""
        return join(self.prefix, name)

    def platform(self, name: str) -> dict[str, Any]:
        return self.platforms.get(name) or {}

    def team(self, slug: str) -> Team:
        return next(t for t in self.teams if t.slug == slug)

    def team_envs(self, channel: Channel | None = None) -> list[TeamEnv]:
        """Every team x env, or only those of teams with an app on `channel`."""
        return [TeamEnv(t, e) for t in self.teams if channel is None or t.uses(channel) for e in self.envs]

    def api_keys(self) -> list[ApiKey]:
        """Every direct-API key: one per app per env, for OpenAI, Claude and Gemini."""
        return [
            ApiKey(provider=provider, team_env=te, app=app)
            for provider in KEY_PROVIDERS
            for te in self.team_envs(provider)
            for app in te.team.apps_for(provider)
        ]

    def alert_emails(self, team: Team) -> list[str]:
        return [e for e in (team.owner, self.finance_email) if e]
