"""Helias AI-spend dashboard on ECS Fargate, behind a public Application Load Balancer.

    ECR helias-dashboard                 the image built from dashboard/ (Dockerfile), linux/arm64
    Secrets Manager (read only)          the chat app's own model keys: openai/ and anthropic/app1401--…
    ECS cluster/service helias-dashboard one Fargate task in the default VPC's public subnets
    ALB helias-dashboard                 public, HTTP :80; tasks accept traffic only from it
    CloudFront                           https://<id>.cloudfront.net in front of the ALB: the demo link

The task role reads the lake the way the dashboard does: Athena in the helias-billing workgroup,
Glue metadata and S3 Tables data of the gold and silver namespaces, and the Athena results bucket.
Nothing else: no bronze, no landing bucket, no writes to the lake.

One task, on purpose: the agent keeps chat sessions and its DuckDB snapshot of the lake on the
task's disk, so a second task would split them. They are rebuilt when the task restarts.
"""

import json
from pathlib import Path
from typing import Final

import pulumi
import pulumi_aws as aws
import pulumi_docker_build as docker_build

NAME: Final = "helias-dashboard"
CONTEXT: Final = Path(__file__).resolve().parents[2] / "dashboard"
PORT: Final = 3000
WORKGROUP: Final = "helias-billing"
TABLE_BUCKET: Final = "helias-billing"
NAMESPACES: Final = ("gold", "silver")
AGENT_KEYS: Final = ("HELIAS_AGENT_ANTHROPIC_API_KEY", "OPENAI_API_KEY")
TAGS: Final = {"app-id": "dashboard", "team": "ai-platform", "cost-center": "cc-1300", "managed-by": "pulumi"}

account = aws.get_caller_identity().account_id
region = aws.get_region().region


def policy(statements: list[dict[str, object]]) -> str:
    return json.dumps({"Version": "2012-10-17", "Statement": statements})


def assume(service: str) -> str:
    return policy([{"Effect": "Allow", "Principal": {"Service": service}, "Action": "sts:AssumeRole"}])


# --- image -------------------------------------------------------------------------------

repo = aws.ecr.Repository(NAME, name=NAME, force_delete=True, image_tag_mutability="MUTABLE", tags=TAGS)
aws.ecr.LifecyclePolicy(
    NAME,
    repository=repo.name,
    policy=json.dumps(
        {
            "rules": [
                {
                    "rulePriority": 1,
                    "description": "keep the last 5 images",
                    "action": {"type": "expire"},
                    "selection": {"tagStatus": "any", "countType": "imageCountMoreThan", "countNumber": 5},
                }
            ]
        }
    ),
)
auth = aws.ecr.get_authorization_token_output(registry_id=repo.registry_id)
image = docker_build.Image(
    NAME,
    context={"location": str(CONTEXT)},
    platforms=[docker_build.Platform.LINUX_ARM64],
    tags=[repo.repository_url.apply(lambda url: f"{url}:latest")],
    exports=[{"registry": {"oci_media_types": False, "push": True}}],
    push=False,
    registries=[{"address": repo.repository_url, "username": auth.user_name, "password": auth.password}],
)
image_ref = pulumi.Output.concat(repo.repository_url, "@", image.digest)

# --- the agent's keys: the chat app's own (info-tech, app1401), so its spend attributes ------
# Each is the registry's secret for the app's key (created by aws/, filled by helias-openai-keys and
# helias-claude-keys). A secret with no value yet is left out: ECS won't start a task whose secret is
# empty, and the chat then offers only the providers it has. `pulumi up` again once a key is stored.
AGENT_KEYS: Final = {
    "OPENAI_API_KEY": "openai/app1401--spend-chat--prod--01",
    "HELIAS_AGENT_ANTHROPIC_API_KEY": "anthropic/app1401--spend-chat--prod--01",
}


def stored(secret: str) -> str | None:
    """The secret's ARN when it holds a value, else None."""
    try:
        return aws.secretsmanager.get_secret_version(secret_id=secret).arn
    except Exception:
        return None


agent_keys = {env: arn for env, name in AGENT_KEYS.items() if (arn := stored(name))}

# Claude without a key: the federation rule's IDs (infra/anthropic). The task writes its STS token to
# the file below and the Anthropic SDK exchanges it (dashboard/src/lib/agent/harness.ts).
federation = pulumi.StackReference("anthropic", stack_name="organization/helias-anthropic/prod").get_output(
    "dashboard_chat_federation"
)
IDENTITY_TOKEN_FILE: Final = "/app/.agent/anthropic-identity.jwt"  # noqa: S105 - a path, not a secret


def federation_env(ids: dict[str, str] | None) -> list[dict[str, str]]:
    if not ids:
        return []
    return [
        {"name": "ANTHROPIC_FEDERATION_RULE_ID", "value": ids["federation_rule_id"]},
        {"name": "ANTHROPIC_ORGANIZATION_ID", "value": ids["organization_id"]},
        {"name": "ANTHROPIC_SERVICE_ACCOUNT_ID", "value": ids["service_account_id"]},
        {"name": "ANTHROPIC_WORKSPACE_ID", "value": ids["workspace_id"]},
        {"name": "ANTHROPIC_IDENTITY_TOKEN_FILE", "value": IDENTITY_TOKEN_FILE},
    ]


pulumi.log.info(f"agent keys attached: {sorted(agent_keys) or 'none'}")

# --- roles -------------------------------------------------------------------------------

execution = aws.iam.Role(f"{NAME}--execution", assume_role_policy=assume("ecs-tasks.amazonaws.com"), tags=TAGS)
aws.iam.RolePolicyAttachment(
    f"{NAME}--execution",
    role=execution.name,
    policy_arn="arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy",
)
if agent_keys:
    aws.iam.RolePolicy(
        f"{NAME}--execution-secrets",
        role=execution.id,
        policy=policy(
            [{"Effect": "Allow", "Action": "secretsmanager:GetSecretValue", "Resource": sorted(agent_keys.values())}]
        ),
    )

# A fixed name: the Claude federation rule (infra/anthropic) matches this exact role ARN.
task = aws.iam.Role(
    f"{NAME}--task", name=f"{NAME}--task", assume_role_policy=assume("ecs-tasks.amazonaws.com"), tags=TAGS
)
# Keyless Claude: STS issues the task a short-lived JWT for Anthropic (outbound web identity federation).
aws.iam.RolePolicy(
    f"{NAME}--task-identity-token",
    role=task.id,
    policy=policy([{"Effect": "Allow", "Action": "sts:GetWebIdentityToken", "Resource": "*"}]),
)
glue = f"arn:aws:glue:{region}:{account}"
results = f"arn:aws:s3:::helias-athena-results-{account}"
table_bucket = f"arn:aws:s3tables:{region}:{account}:bucket/{TABLE_BUCKET}"
aws.iam.RolePolicy(
    f"{NAME}--task-lake-read",
    role=task.id,
    policy=policy(
        [
            {
                "Effect": "Allow",
                "Action": [
                    "athena:StartQueryExecution",
                    "athena:GetQueryExecution",
                    "athena:GetQueryResults",
                    "athena:StopQueryExecution",
                    "athena:GetWorkGroup",
                ],
                "Resource": f"arn:aws:athena:{region}:{account}:workgroup/{WORKGROUP}",
            },
            {
                "Effect": "Allow",
                "Action": [
                    "glue:GetCatalog",
                    "glue:GetCatalogs",
                    "glue:GetDatabase",
                    "glue:GetDatabases",
                    "glue:GetTable",
                    "glue:GetTables",
                    "glue:GetPartitions",
                ],
                "Resource": [
                    f"{glue}:catalog",
                    f"{glue}:catalog/s3tablescatalog",
                    f"{glue}:catalog/s3tablescatalog/{TABLE_BUCKET}",
                    *[f"{glue}:database/s3tablescatalog/{TABLE_BUCKET}/{ns}" for ns in NAMESPACES],
                    *[f"{glue}:table/s3tablescatalog/{TABLE_BUCKET}/{ns}/*" for ns in NAMESPACES],
                ],
            },
            {
                "Effect": "Allow",
                "Action": [
                    "s3tables:GetTableBucket",
                    "s3tables:GetNamespace",
                    "s3tables:ListNamespaces",
                    "s3tables:GetTable",
                    "s3tables:ListTables",
                    "s3tables:GetTableMetadataLocation",
                    "s3tables:GetTableData",
                ],
                "Resource": [table_bucket, f"{table_bucket}/*"],
            },
            # Athena writes each result as CSV here and the dashboard reads it back in one download.
            {
                "Effect": "Allow",
                "Action": [
                    "s3:GetObject",
                    "s3:PutObject",
                    "s3:ListBucket",
                    "s3:GetBucketLocation",
                    "s3:AbortMultipartUpload",
                    "s3:ListMultipartUploadParts",
                ],
                "Resource": [results, f"{results}/*"],
            },
            # Athena asks Lake Formation for data access even in IAM mode; IAM still decides.
            {"Effect": "Allow", "Action": "lakeformation:GetDataAccess", "Resource": "*"},
        ]
    ),
)

# --- network: the default VPC's public subnets, no NAT -------------------------------------

vpc = aws.ec2.get_vpc(default=True)
subnets = aws.ec2.get_subnets(
    filters=[
        {"name": "vpc-id", "values": [vpc.id]},
        {"name": "default-for-az", "values": ["true"]},
    ]
).ids

alb_sg = aws.ec2.SecurityGroup(
    f"{NAME}--alb",
    vpc_id=vpc.id,
    description="Public HTTP to the dashboard load balancer",
    ingress=[{"protocol": "tcp", "from_port": 80, "to_port": 80, "cidr_blocks": ["0.0.0.0/0"],
              "ipv6_cidr_blocks": ["::/0"]}],
    egress=[{"protocol": "-1", "from_port": 0, "to_port": 0, "cidr_blocks": ["0.0.0.0/0"]}],
    tags=TAGS,
)  # fmt: skip
task_sg = aws.ec2.SecurityGroup(
    f"{NAME}--task",
    vpc_id=vpc.id,
    description="Dashboard tasks: traffic from the load balancer only; out to AWS APIs and the model APIs",
    ingress=[{"protocol": "tcp", "from_port": PORT, "to_port": PORT, "security_groups": [alb_sg.id]}],
    egress=[{"protocol": "-1", "from_port": 0, "to_port": 0, "cidr_blocks": ["0.0.0.0/0"]}],
    tags=TAGS,
)

alb = aws.lb.LoadBalancer(
    NAME,
    name=NAME,
    load_balancer_type="application",
    security_groups=[alb_sg.id],
    subnets=subnets,
    # An answer can run a minute with quiet gaps while tools run: keep the stream open.
    idle_timeout=300,
    tags=TAGS,
)
target = aws.lb.TargetGroup(
    NAME,
    name=NAME,
    port=PORT,
    protocol="HTTP",
    target_type="ip",
    vpc_id=vpc.id,
    deregistration_delay=15,
    # /api/health touches no data; / waits on a cold Athena load.
    health_check={"path": "/api/health", "matcher": "200", "interval": 15, "healthy_threshold": 2,
                  "unhealthy_threshold": 3, "timeout": 5},
    tags=TAGS,
)  # fmt: skip
listener = aws.lb.Listener(
    NAME,
    load_balancer_arn=alb.arn,
    port=80,
    protocol="HTTP",
    default_actions=[{"type": "forward", "target_group_arn": target.arn}],
    tags=TAGS,
)

# --- service -----------------------------------------------------------------------------

logs = aws.cloudwatch.LogGroup(NAME, name=f"/ecs/{NAME}", retention_in_days=14, tags=TAGS)
cluster = aws.ecs.Cluster(NAME, name=NAME, tags=TAGS)
definition = aws.ecs.TaskDefinition(
    NAME,
    family=NAME,
    cpu="1024",
    memory="2048",
    network_mode="awsvpc",
    requires_compatibilities=["FARGATE"],
    runtime_platform={"cpu_architecture": "ARM64", "operating_system_family": "LINUX"},
    execution_role_arn=execution.arn,
    task_role_arn=task.arn,
    container_definitions=pulumi.Output.all(image_ref, logs.name, federation).apply(
        lambda a: json.dumps(
            [
                {
                    "name": "dashboard",
                    "image": a[0],
                    "essential": True,
                    "portMappings": [{"containerPort": PORT, "protocol": "tcp"}],
                    "environment": [
                        {"name": "AWS_REGION", "value": region},
                        {"name": "ATHENA_WORKGROUP", "value": WORKGROUP},
                        *federation_env(a[2]),
                    ],
                    "secrets": [{"name": env, "valueFrom": arn} for env, arn in sorted(agent_keys.items())],
                    "logConfiguration": {
                        "logDriver": "awslogs",
                        "options": {
                            "awslogs-group": a[1],
                            "awslogs-region": region,
                            "awslogs-stream-prefix": "dashboard",
                        },
                    },
                }
            ]
        )
    ),
    tags=TAGS,
)
service = aws.ecs.Service(
    NAME,
    name=NAME,
    cluster=cluster.arn,
    task_definition=definition.arn,
    desired_count=1,
    launch_type="FARGATE",
    network_configuration={"subnets": subnets, "security_groups": [task_sg.id], "assign_public_ip": True},
    load_balancers=[{"target_group_arn": target.arn, "container_name": "dashboard", "container_port": PORT}],
    health_check_grace_period_seconds=60,
    deployment_minimum_healthy_percent=0,  # one task: replace it rather than run two
    deployment_maximum_percent=100,
    wait_for_steady_state=True,
    tags=TAGS,
    opts=pulumi.ResourceOptions(depends_on=[listener]),
)

# --- HTTPS: CloudFront in front of the load balancer ----------------------------------------
# Browsers refuse or warn on plain-HTTP links (Chrome's HTTPS-First mode blocks them), and the ALB
# has no certificate without a domain. CloudFront serves https://<id>.cloudfront.net with its own
# certificate and forwards to the ALB. Nothing is cached but Next's fingerprinted static files.
CACHING_DISABLED: Final = "4135ea2d-6df8-44a3-9df3-4b5a84be39ad"  # AWS managed cache policies
CACHING_OPTIMIZED: Final = "658327ea-f89d-4fab-a63d-7e88639e58f6"
ALL_VIEWER_EXCEPT_HOST: Final = "b689b0a8-53d0-40ab-baf2-68738e2966ac"  # AWS managed origin request policy
cdn = aws.cloudfront.Distribution(
    NAME,
    enabled=True,
    comment="Helias AI-spend dashboard (HTTPS front of the public load balancer)",
    price_class="PriceClass_100",
    http_version="http2and3",
    origins=[{
        "origin_id": "alb",
        "domain_name": alb.dns_name,
        "custom_origin_config": {
            "http_port": 80, "https_port": 443, "origin_protocol_policy": "http-only",
            "origin_ssl_protocols": ["TLSv1.2"],
            # An answer streams for up to a minute with quiet gaps while tools run.
            "origin_read_timeout": 60, "origin_keepalive_timeout": 60,
        },
    }],
    default_cache_behavior={
        "target_origin_id": "alb",
        "viewer_protocol_policy": "redirect-to-https",
        "allowed_methods": ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"],
        "cached_methods": ["GET", "HEAD"],
        "cache_policy_id": CACHING_DISABLED,
        "origin_request_policy_id": ALL_VIEWER_EXCEPT_HOST,
        "compress": False,  # compressing would buffer the chat's event stream
    },
    ordered_cache_behaviors=[{
        "path_pattern": "/_next/static/*",
        "target_origin_id": "alb",
        "viewer_protocol_policy": "redirect-to-https",
        "allowed_methods": ["GET", "HEAD"],
        "cached_methods": ["GET", "HEAD"],
        "cache_policy_id": CACHING_OPTIMIZED,
        "compress": True,
    }],
    restrictions={"geo_restriction": {"restriction_type": "none"}},
    viewer_certificate={"cloudfront_default_certificate": True},
    tags=TAGS,
)  # fmt: skip

pulumi.export("url", cdn.domain_name.apply(lambda d: f"https://{d}"))
pulumi.export("load_balancer_url", alb.dns_name.apply(lambda d: f"http://{d}"))
pulumi.export("agent_keys", sorted(agent_keys))
pulumi.export("logs", logs.name)
