"""Bedrock apps inside each team env account.

    Account customer-care--prod
    └─ App app2201--care-bot--prod   one per app that uses Bedrock
       ├─ Resource group, same name (tag query: app-id + env)
       ├─ Inference profile app2201_care-bot_prod_claude-haiku    one per model,
       │  tags cost-center / app-id / env                             what CUR splits on
       └─ IAM user app2201--care-bot--prod--01 + Bedrock API key, same tags

The Bedrock API key belongs to an IAM user with the key's name, since the key
itself can't be named. Inference profile names reject "--" (pattern
([0-9a-zA-Z][ _-]?)+), so they are the one name that uses "_" between parts.
"""

import json
from dataclasses import dataclass
from typing import TYPE_CHECKING

import pulumi
import pulumi_aws as aws

from components import iam
from helias.registry import App, Channel, LookupRow, Registry, TeamEnv, bedrock_profile_name, join

if TYPE_CHECKING:
    from components.organization import TeamAccount

INVOKE_ACTIONS = ["bedrock:InvokeModel", "bedrock:InvokeModelWithResponseStream"]


@dataclass(frozen=True, slots=True)
class BedrockApp:
    """One app's Bedrock API key and the inference profiles it may call."""

    team_env: TeamEnv
    app: App
    key: aws.iam.ServiceSpecificCredential
    profiles: list[aws.bedrock.InferenceProfile]


def _resource_group(te: TeamEnv, app: App, opts: pulumi.ResourceOptions) -> aws.resourcegroups.Group:
    name = te.app_name(app)
    query = {
        "ResourceTypeFilters": ["AWS::AllSupported"],
        "TagFilters": [{"Key": "app-id", "Values": [app.id]}, {"Key": "env", "Values": [te.env]}],
    }
    return aws.resourcegroups.Group(
        f"rg-{name}",
        name=name,
        # Descriptions allow letters, digits, spaces and ._- only.
        description=f"{app.id} {app.short_name} {te.env} in {te.slug}",
        resource_query={"type": "TAG_FILTERS_1_0", "query": json.dumps(query)},
        tags=te.app_tags(app),
        opts=opts,
    )


def _inference_profiles(
    te: TeamEnv, app: App, *, models: dict[str, str], region: str, account: TeamAccount
) -> list[aws.bedrock.InferenceProfile]:
    profiles: list[aws.bedrock.InferenceProfile] = []
    for alias in app.bedrock_models:
        name = bedrock_profile_name(join(te.app_name(app), alias))
        source = account.account.id.apply(
            lambda a, m=models[alias]: f"arn:aws:bedrock:{region}:{a}:inference-profile/{m}"
        )
        profiles.append(
            aws.bedrock.InferenceProfile(
                name,
                name=name,
                # Descriptions allow letters, digits, spaces and a few of :._- only.
                description=f"{app.id} {app.short_name} {te.env} on {models[alias]}",
                model_source={"copy_from": source},
                tags=te.app_tags(app),
                opts=pulumi.ResourceOptions(provider=account.provider),
            )
        )
    return profiles


def _api_key(
    te: TeamEnv, app: App, profiles: list[aws.bedrock.InferenceProfile], opts: pulumi.ResourceOptions
) -> aws.iam.ServiceSpecificCredential:
    key_name = te.key_name(app)
    user = aws.iam.User(key_name, name=key_name, tags=te.app_tags(app), opts=opts)
    aws.iam.UserPolicy(
        f"{key_name}-invoke",
        user=user.name,
        policy=pulumi.Output.all(*[p.arn for p in profiles]).apply(
            lambda arns: iam.policy(
                # Using the Bedrock API key at all; this action takes no resource scope.
                iam.allow("bedrock:CallWithBearerToken", "*"),
                # The first call to a Marketplace model (Claude) subscribes the account to it.
                iam.allow(["aws-marketplace:ViewSubscriptions", "aws-marketplace:Subscribe"], "*"),
                # Invoking only through the app's own profiles, plus the models they route to.
                iam.allow(INVOKE_ACTIONS, [*arns, "arn:aws:bedrock:*::foundation-model/*"]),
            )
        ),
        opts=opts,
    )
    return aws.iam.ServiceSpecificCredential(
        f"{key_name}-key",
        user_name=user.name,
        service_name="bedrock.amazonaws.com",
        credential_age_days=90,
        opts=opts,
    )


def build(reg: Registry, accounts: list[TeamAccount]) -> list[BedrockApp]:
    cfg = reg.platform("aws")
    region: str = cfg.get("region") or "us-east-1"
    models: dict[str, str] = cfg.get("models") or {}

    keys: dict[str, pulumi.Output[str]] = {}
    profiles_out: list[pulumi.Output[tuple[str, dict[str, str]]]] = []
    lookup: list[LookupRow] = []
    apps: list[BedrockApp] = []
    for account in accounts:
        te = account.team_env
        opts = pulumi.ResourceOptions(provider=account.provider)
        for app in te.team.apps_for(Channel.BEDROCK):
            _resource_group(te, app, opts)
            profiles = _inference_profiles(te, app, models=models, region=region, account=account)
            key = _api_key(te, app, profiles, opts)
            keys[te.key_name(app)] = pulumi.Output.secret(key.service_credential_secret)
            apps.append(BedrockApp(te, app, key, profiles))
            profiles_out += [
                p.arn.apply(lambda arn, a=app.id, t=te.slug: (arn, {"app_id": a, "team_env": t})) for p in profiles
            ]
            lookup.append(te.lookup_row(app, Channel.BEDROCK, key.service_specific_credential_id))

    # Read one with: pulumi stack output helias_bedrock_keys --show-secrets
    pulumi.export("helias_bedrock_keys", keys)
    pulumi.export("helias_key_lookup", lookup)
    # Application inference profile ARN -> app: CUR names the profile on every Bedrock line,
    # so the billing stack attributes Bedrock cost without waiting for cost allocation tags.
    pulumi.export("helias_bedrock_profiles", pulumi.Output.all(*profiles_out).apply(dict))
    return apps
