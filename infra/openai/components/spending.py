"""Spend controls: a hard monthly limit on every project and every API key, plus alerts.

    Project storefront--prod      hard limit = the team's monthly_budget_usd; alerts at 50% and 80%
    API key app2101--search--prod--01   hard limit = key_spend_limit_usd

The keys are created outside Pulumi (`uv run helias-openai-keys`), so their IDs come
from registry/key-lookup.csv. A key that isn't in the table yet gets its limit on
the next `pulumi up` after it's created.
"""

import pulumi
import pulumi_openai as openai

from helias import lookup
from helias.registry import Channel, Registry

ALERT_PERCENTS = (50, 80)


def _project_limits(reg: Registry, projects: dict[str, openai.Project]) -> None:
    for te in reg.team_envs(Channel.OPENAI):
        if not te.monthly_budget_usd:
            continue
        project, cents = projects[te.slug], te.monthly_budget_usd * 100
        # OpenAI rejects a hard limit below any alert, and an alert too small for the
        # current limit. So when thresholds change: delete the old alerts, update the
        # limit, then create the new alerts (alerts depend on the limit, delete first).
        limit = openai.ProjectSpendLimit(
            f"{te.slug}-spend-limit", project_id=project.id, threshold_amount=cents, currency="USD", interval="month"
        )
        for pct in ALERT_PERCENTS:
            openai.ProjectSpendAlert(
                f"{te.slug}-spend-alert-{pct}",
                project_id=project.id,
                threshold_amount=cents * pct // 100,
                currency="USD",
                interval="month",
                notification_channel_type="email",
                notification_channel_recipients=reg.alert_emails(te.team),
                # Letters, digits, spaces and ()+,-./_ only.
                notification_channel_subject_prefix=f"{te.slug} OpenAI spend {pct} pct",
                opts=pulumi.ResourceOptions(
                    depends_on=[limit], replace_on_changes=["thresholdAmount"], delete_before_replace=True
                ),
            )


def _key_limits(reg: Registry, projects: dict[str, openai.Project]) -> None:
    if not reg.key_spend_limit_usd:
        return
    # Open lookup rows are the keys that exist now; closed rows are history.
    key_ids = {
        r["key_name"]: r["provider_key_id"] for r in lookup.read() if r["provider"] == Channel.OPENAI and not r["to"]
    }
    missing: list[str] = []
    for te in reg.team_envs(Channel.OPENAI):
        for app in te.team.apps_for(Channel.OPENAI):
            if not (key_id := key_ids.get(te.key_name(app))):
                missing.append(te.key_name(app))
                continue
            openai.ProjectApiKeySpendLimit(
                f"{te.key_name(app)}-spend-limit",
                project_id=projects[te.slug].id,
                api_key_id=key_id,
                threshold_amount=reg.key_spend_limit_usd * 100,
                currency="USD",
                interval="month",
            )
    if missing:
        pulumi.log.warn(f"no key ID yet for {missing}: run `uv run helias-openai-keys`, then `pulumi up` again")


def build(reg: Registry, projects: dict[str, openai.Project]) -> None:
    _project_limits(reg, projects)
    _key_limits(reg, projects)
