"""Scheduled dummy traffic: Secrets Manager + Lambda + EventBridge.

    Secrets Manager  openai/app2101--search--prod--01          one secret per API key, tagged
                     anthropic/app2201--care-bot--prod--01  cost-center / app-id / env
                     gemini/app6101--copywriter--prod--02
    Lambda           llm-dummy-traffic                         reads every secret; each key calls a
                                                               few models per run, rotating through
                                                               dummy_traffic.models
    EventBridge      llm-dummy-traffic                         `dummy_traffic.schedule`

Pulumi creates each secret but never its value, so key values stay out of
Pulumi state. The tools that create keys write the values with the AWS CLI
(`uv run helias-openai-keys`). The Lambda skips secrets with no value, so keys
can be added one provider at a time.
"""

import json
from pathlib import Path
from typing import TYPE_CHECKING, Any, Final

import pulumi
import pulumi_aws as aws

from components import iam
from helias.registry import ApiKey, Channel, Registry, TeamEnv

if TYPE_CHECKING:
    from components.bedrock import BedrockApp

CODE: Final = Path(__file__).resolve().parents[1] / "lambda" / "dummy_traffic"
RUNTIME: Final = "python3.14"
HOURS_PER_UNIT: Final = {"minute": 1 / 60, "minutes": 1 / 60, "hour": 1, "hours": 1, "day": 24, "days": 24}


def _hours(schedule: str) -> float:
    """rate(4 hours) -> 4, so the Lambda can rotate models once per run."""
    value, unit = schedule.removeprefix("rate(").removesuffix(")").split()
    return float(value) * HOURS_PER_UNIT[unit]


def _secret(key: ApiKey) -> aws.secretsmanager.Secret:
    return aws.secretsmanager.Secret(
        key.secret_name,
        name=key.secret_name,
        description=f"{key.provider} API key {key.name} ({key.app.name}, {key.team_env.slug})",
        recovery_window_in_days=7,
        tags=key.team_env.app_tags(key.app) | {"provider": key.provider},
    )


def _bedrock_secret(app: BedrockApp) -> tuple[aws.secretsmanager.Secret, pulumi.Output[dict[str, Any]]]:
    """Secret for a Bedrock key, with its value: the key is a Pulumi resource, so its value
    is already in state and Pulumi can store it (unlike the direct-API keys)."""
    te, key_name = app.team_env, app.team_env.key_name(app.app)
    name = f"bedrock/{key_name}"
    secret = aws.secretsmanager.Secret(
        name,
        name=name,
        description=f"bedrock API key {key_name} ({te.slug})",
        recovery_window_in_days=7,
        tags=te.app_tags(app.app) | {"provider": "bedrock"},
    )
    aws.secretsmanager.SecretVersion(
        f"{name}-value", secret_id=secret.id, secret_string=app.key.service_credential_secret
    )
    spec = pulumi.Output.all(*[p.arn for p in app.profiles]).apply(
        lambda arns: {
            "provider": "bedrock",
            "secret": name,
            "key_name": key_name,
            "app_id": app.app.id,
            "env": te.env,
            "models": list(arns),  # the app's own inference profiles
        }
    )
    return secret, spec


AZURE_STACK: Final = "organization/helias-storage-azure/prod"
GCP_STACK: Final = "organization/helias-storage-gcp/prod"


def _vertex_secrets(reg: Registry) -> list[tuple[aws.secretsmanager.Secret, pulumi.Output[dict[str, Any]]]]:
    """Secrets for the Vertex AI keys, read from the gcp/ stack's outputs. Each call sends
    the app's labels, which is how Vertex AI splits a shared team project's cost per app."""
    pairs = [(te, app) for te in reg.team_envs(Channel.VERTEX) for app in te.team.apps_for(Channel.VERTEX)]
    if not pairs:
        return []
    gcp = pulumi.StackReference(GCP_STACK)
    keys, apps = gcp.get_output("helias_vertex_keys"), gcp.get_output("helias_vertex_apps")
    out: list[tuple[aws.secretsmanager.Secret, pulumi.Output[dict[str, Any]]]] = []
    for te, app in pairs:
        key_name = te.key_name(app)
        name = f"vertex/{key_name}"
        secret = aws.secretsmanager.Secret(
            name,
            name=name,
            description=f"vertex API key {key_name} ({te.slug})",
            recovery_window_in_days=7,
            tags=te.app_tags(app) | {"provider": "vertex"},
        )
        aws.secretsmanager.SecretVersion(
            f"{name}-value", secret_id=secret.id, secret_string=keys.apply(lambda k, n=key_name: k[n])
        )
        spec = apps.apply(
            lambda a, k=key_name, s=name, i=app.id, e=te.env: {
                "provider": "vertex",
                "secret": s,
                "key_name": k,
                "app_id": i,
                "env": e,
                "project": a[k]["project"],
                "labels": {lk: lv for lk, lv in a[k]["labels"].items() if lk != "managed-by"},
            }
        )
        out.append((secret, spec))
    return out


def _azure_secrets(reg: Registry) -> list[tuple[aws.secretsmanager.Secret, pulumi.Output[dict[str, Any]]]]:
    """Secrets for the Foundry resources' keys, read from the azure/ stack's outputs.
    Azure keys can't be named, so each secret is named after the app's key name."""
    deferred = set(reg.platform("azure").get("deferred_subscriptions") or [])
    teams = [te for te in reg.team_envs(Channel.AZURE_OPENAI) if te.slug not in deferred]
    if not teams:
        return []
    azure = pulumi.StackReference(AZURE_STACK)
    keys, apps = azure.get_output("helias_foundry_keys"), azure.get_output("helias_foundry_apps")
    out: list[tuple[aws.secretsmanager.Secret, pulumi.Output[dict[str, Any]]]] = []
    for te in teams:
        for app in te.team.apps_for(Channel.AZURE_OPENAI):
            key_name, app_name = te.key_name(app), te.app_name(app)
            name = f"azure-openai/{key_name}"
            secret = aws.secretsmanager.Secret(
                name,
                name=name,
                description=f"azure-openai key1 of Foundry resource for {key_name} ({te.slug})",
                recovery_window_in_days=7,
                tags=te.app_tags(app) | {"provider": "azure-openai"},
            )
            aws.secretsmanager.SecretVersion(
                f"{name}-value", secret_id=secret.id, secret_string=keys.apply(lambda k, n=key_name: k[n])
            )
            spec = apps.apply(
                lambda a, n=app_name, k=key_name, s=name, i=app.id, e=te.env: {
                    "provider": "azure-openai",
                    "secret": s,
                    "key_name": k,
                    "app_id": i,
                    "env": e,
                    "endpoint": a[n]["endpoint"],
                    "models": a[n]["deployments"],
                }
            )
            out.append((secret, spec))
    return out


def _key_spec(key: ApiKey) -> dict[str, str]:
    """What the Lambda needs to know about a key (no secret)."""
    return {
        "provider": str(key.provider),
        "secret": key.secret_name,
        "key_name": key.name,
        "app_id": key.app.id,
        "env": key.team_env.env,
    }


def _role(name: str, secrets: list[aws.secretsmanager.Secret], tags: dict[str, str]) -> aws.iam.Role:
    role = aws.iam.Role(name, name=name, assume_role_policy=iam.trust("lambda.amazonaws.com"), tags=tags)
    aws.iam.RolePolicyAttachment(
        f"{name}-logs",
        role=role.name,
        policy_arn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole",
    )
    aws.iam.RolePolicy(
        f"{name}-read-keys",
        role=role.id,
        policy=pulumi.Output.all(*[s.arn for s in secrets]).apply(
            lambda arns: iam.policy(iam.allow("secretsmanager:GetSecretValue", arns))
        ),
    )
    return role


def build(reg: Registry, bedrock_apps: list[BedrockApp]) -> None:
    if not (cfg := reg.dummy_traffic):
        return
    name: str = cfg["name"]
    tags = TeamEnv(reg.team(cfg["owner_team"]), "prod").tags | {"app-id": name}

    keys = reg.api_keys()
    secrets = [_secret(key) for key in keys]  # every key's secret, dummy traffic or not
    # Keys of apps that serve real traffic (dummy_traffic: false) aren't called or readable here.
    called = [k for k, s in zip(keys, secrets, strict=True) if k.app.dummy_traffic]
    readable = [s for k, s in zip(keys, secrets, strict=True) if k.app.dummy_traffic]
    bedrock = [_bedrock_secret(app) for app in bedrock_apps] + _azure_secrets(reg) + _vertex_secrets(reg)
    readable += [secret for secret, _ in bedrock]
    key_specs = pulumi.Output.all(*[spec for _, spec in bedrock]).apply(
        # Sorted: stack output maps don't keep key order, and an unordered list would redeploy every time.
        lambda specs: json.dumps(
            sorted([_key_spec(k) for k in called] + list(specs), key=lambda s: (s["provider"], s["key_name"])),
            sort_keys=True,
        )
    )
    role = _role(name, readable, tags)

    log_group = aws.cloudwatch.LogGroup(name, name=f"/aws/lambda/{name}", retention_in_days=30, tags=tags)
    fn = aws.lambda_.Function(
        name,
        name=name,
        description="Tiny requests with every Helias API key, for billing data",
        runtime=RUNTIME,
        handler="handler.handler",
        # The key list ships in the package: with profile ARNs it outgrows Lambda's 4 KB env limit.
        code=key_specs.apply(
            lambda specs: pulumi.AssetArchive(
                {"handler.py": pulumi.FileAsset(str(CODE / "handler.py")), "keys.json": pulumi.StringAsset(specs)}
            )
        ),
        role=role.arn,
        timeout=300,
        memory_size=128,
        environment={
            "variables": {
                "MODELS": json.dumps(cfg["models"]),
                "MODELS_PER_KEY_PER_RUN": str(cfg.get("models_per_key_per_run", 3)),
                "RUN_INTERVAL_HOURS": str(_hours(cfg["schedule"])),
                "MAX_OUTPUT_TOKENS": str(cfg.get("max_output_tokens", 16)),
            }
        },
        tags=tags,
        opts=pulumi.ResourceOptions(depends_on=[log_group]),
    )

    rule = aws.cloudwatch.EventRule(
        name, name=name, description=f"Run {name}", schedule_expression=cfg["schedule"], tags=tags
    )
    aws.cloudwatch.EventTarget(name, rule=rule.name, arn=fn.arn)
    aws.lambda_.Permission(
        f"{name}-from-eventbridge",
        action="lambda:InvokeFunction",
        function=fn.name,
        principal="events.amazonaws.com",
        source_arn=rule.arn,
    )

    pulumi.export("dummy_traffic_function", fn.name)
    pulumi.export("dummy_traffic_schedule", rule.schedule_expression)
    pulumi.export(
        "api_key_secrets",
        [k.secret_name for k in keys] + [f"bedrock/{a.team_env.key_name(a.app)}" for a in bedrock_apps],
    )
