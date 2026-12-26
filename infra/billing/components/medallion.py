"""Medallion reference data and saved analysis queries.

    landing/_dims/helias-dims.json      dimension data, rebuilt by every `pulumi up` from the
                                        registry (teams, apps, departments, budgets),
                                        registry/key-lookup.csv (every key ever issued, with
                                        validity) and the platform stacks' outputs (which
                                        project / workspace / account / subscription belongs
                                        to which team env); refresh-medallion loads it into
                                        silver.dim_*
    Athena saved queries "helias gold/*"  starting points over the gold tables

The namespaces themselves are in components/lake.py; the SQL that builds silver and gold
ships in the collector image (helias_collectors/sql, helias_collectors/medallion.py).
"""

# ruff: noqa: S608 - the saved queries are module constants, not built from input
import json
from typing import TYPE_CHECKING, Any, Final

import pulumi
import pulumi_aws as aws
import yaml

from components.analytics import WORKGROUP
from helias import lookup
from helias.registry import find_registry, load

if TYPE_CHECKING:
    from components.lake import Lake

DIMS_KEY: Final = "_dims/helias-dims.json"
GOLD: Final = '"s3tablescatalog/helias-billing".gold'
# Starting points for analysts (Athena console -> Saved queries).
QUERIES: Final = {
    "spend-by-team-this-month": f"""SELECT department, team_env, sum(cost_usd) AS usd
FROM {GOLD}.spend_daily WHERE usage_month = date_trunc('month', current_date)
GROUP BY 1, 2 ORDER BY usd DESC""",
    "price-per-model-and-channel": f"""SELECT model, model_vendor, channel,
       sum(cost_usd) / nullif(sum(tokens), 0) * 1e6 AS usd_per_mtok, sum(tokens) AS tokens
FROM {GOLD}.model_unit_cost_daily WHERE usage_date >= current_date - INTERVAL '30' DAY
GROUP BY 1, 2, 3 ORDER BY model, usd_per_mtok""",
    "budget-status": f"""SELECT team_env, budget_usd, spend_usd, forecast_usd, spend_pct_of_budget
FROM {GOLD}.budget_monthly WHERE usage_month = date_trunc('month', current_date) ORDER BY forecast_usd DESC""",
    "waste-signals": f"""SELECT usage_month, attribution, key_retired, sum(cost_usd) AS usd
FROM {GOLD}.spend_daily WHERE attribution IN ('unattributed', 'team-scope') OR key_retired
GROUP BY 1, 2, 3 ORDER BY 1 DESC, usd DESC""",
    "reconciliation-mismatches": f"""SELECT * FROM {GOLD}.reconciliation_daily
WHERE status <> 'match' ORDER BY usage_date DESC""",
    "pipeline-health": f"SELECT * FROM {GOLD}.pipeline_health ORDER BY bronze_table",
}
# platform -> (stack, output: {team env slug: scope id}, scope type)
TEAM_SCOPES: Final = {
    "openai": ("organization/helias-openai/prod", "helias_openai_projects", "project"),
    "anthropic": ("organization/helias-anthropic/prod", "helias_anthropic_workspaces", "workspace"),
    "gcp": ("organization/helias-storage-gcp/prod", "helias_projects", "project"),
    "azure": ("organization/helias-storage-azure/prod", "helias_subscriptions", "subscription"),
    "aws": ("organization/helias-storage-aws/prod", "helias_accounts", "account"),
}

type Doc = dict[str, list[dict[str, Any]]]


def _registry_dims() -> tuple[list[dict[str, Any]], list[dict[str, Any]], dict[tuple[str, str], str]]:
    """team envs, apps, and (app id, env) -> team env slug."""
    reg = load()
    depts = {d.slug: d for d in reg.departments}

    def chain(slug: str) -> list[str]:
        out = []
        while slug in depts:
            out.append(slug)
            slug = depts[slug].parent or ""
        return out[::-1]  # top department first

    team_envs, apps, app_team_env = [], [], {}
    for te in reg.team_envs():
        path = chain(te.team.department)
        team_envs.append(
            {
                "team_env": te.slug,
                "team": te.team.slug,
                "team_name": te.team.name,
                "env": te.env,
                "cost_center": te.cost_center,
                "department": path[0] if path else None,
                "department_name": depts[path[0]].name if path else None,
                "sub_department": path[-1] if len(path) > 1 else None,
                "sub_department_name": depts[path[-1]].name if len(path) > 1 else None,
                "monthly_budget_usd": te.finance_budget_usd,  # finance's budget, not the hard cap
                "effective_from": te.team.effective_from,
            }
        )
        for app in te.team.apps:
            app_team_env[(app.id, te.env)] = te.slug
    for team in reg.teams:
        apps += [
            {"app_id": a.id, "short_name": a.short_name, "app_name": a.name, "team": team.slug,
             "cost_center": team.cost_center, "effective_from": a.effective_from}
            for a in team.apps
        ]  # fmt: skip
    return team_envs, apps, app_team_env


def _models() -> list[dict[str, Any]]:
    """registry/models.yaml: the model catalog (one canonical name per model, with aliases)."""
    raw = yaml.safe_load(find_registry().with_name("models.yaml").read_text()) or {}
    return sorted(raw.get("models") or [], key=lambda m: m["model"])


def _dims() -> pulumi.Output[str]:
    team_envs, apps, app_team_env = _registry_dims()
    extra_scopes = load().attribution_scopes
    refs = {
        platform: pulumi.StackReference(f"curated-{platform}", stack_name=stack)
        for platform, (stack, _, _) in TEAM_SCOPES.items()
    }
    outputs = [refs[p].get_output(name) for p, (_, name, _) in TEAM_SCOPES.items()]
    gemini_apps = refs["gcp"].get_output("helias_gemini_app_projects")
    bedrock_profiles = refs["aws"].get_output("helias_bedrock_profiles")
    foundry_apps = refs["azure"].get_output("helias_foundry_apps")

    def build(args: list[Any]) -> str:
        *team_scopes, gemini, profiles, foundry = args
        scopes = [
            {"platform": p, "scope_type": kind, "scope_id": sid, "team_env": te, "app_id": None}
            for (p, (_, _, kind)), mapping in zip(TEAM_SCOPES.items(), team_scopes, strict=True)
            for te, sid in (mapping or {}).items()
        ]
        # One AI Studio project per app: the project names the app.
        for app_name, project_id in (gemini or {}).items():
            app_id, env = app_name.split("--")[0], app_name.split("--")[-1]
            scopes.append(
                {"platform": "gcp", "scope_type": "app-project", "scope_id": project_id,
                 "team_env": app_team_env.get((app_id, env)), "app_id": app_id}
            )  # fmt: skip
        # One application inference profile per app and model: CUR names it on each line.
        for arn, p in (profiles or {}).items():
            scopes.append({"platform": "aws", "scope_type": "inference-profile", "scope_id": arn,
                           "team_env": p["team_env"], "app_id": p["app_id"]})  # fmt: skip
        # One Foundry resource per app, named hl--<app name>.
        for app_name in foundry or {}:
            app_id, env = app_name.split("--")[0], app_name.split("--")[-1]
            scopes.append({"platform": "azure", "scope_type": "foundry-resource", "scope_id": f"hl--{app_name}",
                           "team_env": app_team_env.get((app_id, env)), "app_id": app_id})  # fmt: skip
        # Containers outside the team envs that belong to an app (registry attribution_scopes).
        scopes += [
            {k: s.get(k) for k in ("platform", "scope_type", "scope_id", "team_env", "app_id")} for s in extra_scopes
        ]
        # Stack output maps don't keep key order: sort so an unchanged org writes an identical document.
        scopes.sort(key=lambda s: (s["platform"], s["scope_type"], s["scope_id"]))
        doc: Doc = {"team_envs": team_envs, "apps": apps, "scopes": scopes, "models": _models()}
        return json.dumps(doc, sort_keys=True, indent=1)

    return pulumi.Output.all(*outputs, gemini_apps, bedrock_profiles, foundry_apps).apply(build)


def build(lake: Lake) -> None:
    dims = aws.s3.BucketObjectv2(
        "helias-dims",
        bucket=lake.landing.id,
        key=DIMS_KEY,
        content=_dims(),
        content_type="application/json",
    )
    for name, sql in QUERIES.items():
        aws.athena.NamedQuery(
            f"gold-{name}", name=f"helias gold/{name}", workgroup=WORKGROUP, database="gold", query=sql
        )
    # The key lookup is its own document: the key CLIs publish it too (helias.lookup.publish).
    aws.s3.BucketObjectv2(
        "helias-key-lookup",
        bucket=lake.landing.id,
        key=lookup.DIMS_KEY_OBJECT,
        content=lookup.dims_document(),
        content_type="application/json",
    )
    pulumi.export("medallion_dims", dims.key)
