"""Azure OpenAI apps: a resource group and a Foundry resource per app, in its team env subscription.

    Subscription ai-platform--prod
    └─ Resource group app1301--llm-gateway--prod
       └─ Foundry resource hl--app1301--llm-gateway--prod   tags cost-center / app-id / env

The Foundry resource name becomes a public subdomain, unique across all of
Azure, so it's the one Azure name with the org prefix. Azure keys can't be
named; each Foundry resource's key1/key2 belong to that one app, so the resource
plays the key's part in the lookup table.
"""

import json
from typing import TYPE_CHECKING, Any

import pulumi
from pulumi_azure_native import cognitiveservices, resources

from helias.registry import Channel, LookupRow, Registry

if TYPE_CHECKING:
    from components.subscriptions import TeamSubscription


def _deployments(
    name: str,
    account: cognitiveservices.Account,
    rg: resources.ResourceGroup,
    models: list[dict[str, Any]],
    opts: pulumi.ResourceOptions,
) -> list[str]:
    """One deployment per model, named after the model. Azure rejects
    concurrent deployments on one account, so each waits for the previous one."""
    previous: list[pulumi.Resource] = []
    for m in models:
        deployment = cognitiveservices.Deployment(
            f"{name}--{m['name']}",
            account_name=account.name,
            resource_group_name=rg.name,
            deployment_name=m["name"],
            sku={"name": m.get("sku", "GlobalStandard"), "capacity": m["capacity"]},
            properties={"model": {"format": "OpenAI", "name": m["name"], "version": m["version"]}},
            opts=pulumi.ResourceOptions.merge(opts, pulumi.ResourceOptions(depends_on=previous)),
        )
        previous = [deployment]
    return [m["name"] for m in models]


COST_CONTROL_API = "2026-11-15-preview"
COST_CONTROL_START = "2026-12-01T00:00:00Z"  # first of a month
COST_CONTROL_END = "2027-12-01T00:00:00Z"  # required; extend it before it passes


def _cost_control(
    name: str, account: cognitiveservices.Account, rg: resources.ResourceGroup, usd: int, opts: pulumi.ResourceOptions
) -> None:
    """A Foundry cost control: block every request on the resource once monthly spend reaches `usd`.
    Cost controls are a preview ARM type with no Pulumi resource yet, so this deploys an ARM template."""
    control = {
        "type": "Microsoft.CognitiveServices/accounts/costControls",
        "apiVersion": COST_CONTROL_API,
        "name": "[concat(parameters('account'), '/monthly-cap')]",
        "properties": {
            "category": "Cost",
            "amount": usd,
            "timeGrain": "Monthly",
            "timePeriod": {"startDate": COST_CONTROL_START, "endDate": COST_CONTROL_END},
            "providerProperties": {
                "actions": {
                    "Block_GreaterThanOrEqualTo_100_Percent": {
                        "type": "Block",
                        "operator": "GreaterThanOrEqualTo",
                        "threshold": 100,
                        "thresholdType": "Percentage",
                    }
                }
            },
        },
    }
    template = {
        "$schema": "https://schema.management.azure.com/schemas/2019-04-01/deploymentTemplate.json#",
        "contentVersion": "1.0.0.0",
        "parameters": {"account": {"type": "string"}},
        "resources": [control],
    }
    resources.Deployment(
        f"{name}--cost-control",
        deployment_name=f"{name}--cost-control"[:64],
        resource_group_name=rg.name,
        properties={
            "mode": resources.DeploymentMode.INCREMENTAL,
            "template": json.loads(json.dumps(template)),
            "parameters": {"account": {"value": account.name}},
        },
        opts=opts,
    )


def build(reg: Registry, subscriptions: list[TeamSubscription]) -> None:
    cfg = reg.platform("azure")
    location: str = cfg.get("location") or "eastus"
    models: list[dict[str, Any]] = cfg.get("models") or []
    endpoints: dict[str, pulumi.Output[str]] = {}
    apps: dict[str, dict[str, object]] = {}
    keys: dict[str, pulumi.Output[str]] = {}
    lookup: list[LookupRow] = []

    for sub in subscriptions:
        te = sub.team_env
        opts = pulumi.ResourceOptions(provider=sub.provider)
        for app in te.team.apps_for(Channel.AZURE_OPENAI):
            name, tags = te.app_name(app), te.app_tags(app)
            account_name = reg.global_name(name)
            rg = resources.ResourceGroup(
                f"rg-{name}", resource_group_name=name, location=location, tags=tags, opts=opts
            )
            account = cognitiveservices.Account(
                f"aif-{account_name}",
                account_name=account_name,
                resource_group_name=rg.name,
                location=location,
                kind="AIServices",
                sku={"name": "S0"},
                properties={"custom_sub_domain_name": account_name, "public_network_access": "Enabled"},
                tags=tags,
                opts=opts,
            )
            endpoints[name] = account.properties.endpoint
            deployments = _deployments(account_name, account, rg, models, opts)
            if te.monthly_budget_usd:
                _cost_control(account_name, account, rg, te.monthly_budget_usd, opts)
            apps[name] = {
                "key_name": te.key_name(app),
                "endpoint": account.properties.endpoint,
                "deployments": deployments,
            }
            # key1 belongs to this app alone; aws/ stores it in Secrets Manager.
            keys[te.key_name(app)] = pulumi.Output.secret(
                cognitiveservices.list_account_keys_output(
                    account_name=account.name,
                    resource_group_name=rg.name,
                    opts=pulumi.InvokeOptions(provider=sub.provider),
                ).key1
            )
            lookup.append(te.lookup_row(app, Channel.AZURE_OPENAI, account.id))

    pulumi.export("helias_foundry_endpoints", endpoints)
    # For aws/components/dummy_traffic.py (StackReference): endpoint, deployments, key name.
    pulumi.export("helias_foundry_apps", apps)
    pulumi.export("helias_foundry_keys", keys)
    pulumi.export("helias_key_lookup", lookup)
