"""One subscription per team env, under its team's management group.

    Management group customer-care
    └─ Subscription customer-care--prod   tag inheritance on

Resource groups split apps, never environments: each env is its own subscription.
Only teams with an app on Azure OpenAI get subscriptions (like the direct APIs):
pay-as-you-go accounts are throttled and capped on how many they can create.
Creating subscriptions needs an EA or MCA billing scope. While
`platforms.azure.billing_scope` is null, this creates nothing.
"""

from dataclasses import dataclass
from typing import TYPE_CHECKING

import pulumi
import pulumi_azure_native as azure_native
from pulumi_azure_native import consumption, costmanagement, management, subscription

from helias.registry import Channel

if TYPE_CHECKING:
    from helias.registry import Registry, TeamEnv


@dataclass(frozen=True, slots=True)
class TeamSubscription:
    """A team env's subscription, and a provider that acts inside it."""

    team_env: TeamEnv
    subscription_id: pulumi.Output[str]
    provider: azure_native.Provider


def build(reg: Registry, team_groups: dict[str, management.ManagementGroup]) -> list[TeamSubscription]:
    if not (billing_scope := reg.platform("azure").get("billing_scope")):
        pulumi.log.warn(
            "registry platforms.azure.billing_scope is null: building management groups only, no subscriptions"
        )
        pulumi.export("helias_subscriptions", {})
        return []

    deferred = set(reg.platform("azure").get("deferred_subscriptions") or [])
    if deferred:
        pulumi.log.warn(f"registry platforms.azure.deferred_subscriptions: not creating {sorted(deferred)}")
    subs: list[TeamSubscription] = []
    for te in reg.team_envs(Channel.AZURE_OPENAI):
        if te.slug in deferred:
            continue
        alias = subscription.Alias(
            te.slug,
            alias_name=te.slug,
            properties={
                "display_name": te.slug,
                "billing_scope": billing_scope,
                "workload": "Production" if te.env == "prod" else "DevTest",
                "additional_properties": {"management_group_id": team_groups[te.team.slug].id, "tags": te.tags},
            },
        )
        sub_id = alias.properties.apply(lambda p: p.subscription_id)
        # Subscription tags reach every cost row, including untagged resources.
        costmanagement.TagInheritanceSetting(
            f"{te.slug}-tag-inheritance",
            scope=sub_id.apply(lambda s: f"subscriptions/{s}"),
            type="taginheritance",
            kind="taginheritance",
            properties={"prefer_container_tags": False},
        )
        provider = azure_native.Provider(f"azure-{te.slug}", subscription_id=sub_id)
        if te.monthly_budget_usd:
            # Alerts only; the Foundry cost controls (foundry.py) are what block.
            consumption.Budget(
                f"budget-{te.slug}",
                budget_name=te.slug,
                scope=sub_id.apply(lambda s: f"/subscriptions/{s}"),
                amount=te.monthly_budget_usd,
                category="Cost",
                time_grain="Monthly",
                time_period={"start_date": "2026-12-01T00:00:00Z"},
                notifications={
                    f"actual-{pct}": {
                        "enabled": True,
                        "operator": "GreaterThanOrEqualTo",
                        "threshold": pct,
                        "contact_emails": reg.alert_emails(te.team),
                    }
                    for pct in (80, 100)
                },
                opts=pulumi.ResourceOptions(provider=provider),
            )
        subs.append(TeamSubscription(te, sub_id, provider))

    pulumi.export("helias_subscriptions", {s.team_env.slug: s.subscription_id for s in subs})
    return subs
