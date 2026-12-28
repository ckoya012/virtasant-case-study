"""Collector Lambdas: one container image, one function per source.

    ECR helias-billing-collectors        image built from billing/collectors (Python 3.14, arm64)
    Lambda collect-openai                every 5 minutes (EventBridge Scheduler)
    Lambda collect-anthropic             every 5 minutes
    Lambda collect-gcp                   every 5 minutes: Cloud Billing export (BigQuery), keyless
    Lambda collect-fx                    hourly: Bank of Canada daily FX rates -> raw.fx_rates
    Lambda refresh-medallion             every 5 minutes: bronze -> silver -> gold (Athena UNLOAD +
                                         atomic Iceberg replace), when something changed
    Lambda load-aws-cur                  on each CUR manifest written to landing/aws/cur/ (S3 event)
    Lambda load-azure-focus              on each Azure FOCUS export manifest (Event Grid webhook,
                                         see components/azure_focus.py)
    Secrets collectors/openai-admin-key, collectors/anthropic-admin-key
                                         created empty; values go in with the AWS CLI

PyIceberg + pyarrow are too big for a zip package, hence the image. Every
function writes the raw response to landing and upserts rows into S3 Tables.
"""

import json
from dataclasses import dataclass
from pathlib import Path
from typing import TYPE_CHECKING, Final

import pulumi
import pulumi_aws as aws
import pulumi_docker_build as docker_build

from components.azure_focus import SAS_EXPIRY
from components.cur_export import PREFIX as CUR_PREFIX
from components.lake import TAGS, Lake
from components.medallion import DIMS_KEY

HISTORY_START: Final = "2025-01-01"  # first month silver and gold cover (the backfilled history starts here)

if TYPE_CHECKING:
    from components.analytics import Analytics
    from components.azure_focus import AzureSource

CONTEXT: Final = Path(__file__).resolve().parents[1] / "collectors"
SCHEDULE: Final = "rate(5 minutes)"
SECRETS: Final = ("collectors/openai-admin-key", "collectors/anthropic-admin-key")


GCP_STACK: Final = "organization/helias-storage-gcp/prod"


@dataclass(frozen=True, slots=True)
class Collector:
    name: str
    handler: str
    schedule: str | None  # None: triggered by an event instead
    secret: str | None = None
    gcp: bool = False  # reads GCP through Workload Identity Federation
    azure: bool = False  # reads the Azure export through a SAS; invokes itself async
    athena: bool = False  # runs Athena queries in the helias-billing workgroup
    sweep: bool = False  # also runs hourly with {"sweep": true}: loads exports an event missed
    dead_letter: bool = False  # async invocations that still fail after retries land in the DLQ


COLLECTORS: Final = (
    Collector("collect-openai", "helias_collectors.handler.openai_handler", SCHEDULE, SECRETS[0]),
    Collector("collect-anthropic", "helias_collectors.handler.anthropic_handler", SCHEDULE, SECRETS[1]),
    Collector("collect-gcp", "helias_collectors.handler.gcp_handler", SCHEDULE, gcp=True),
    Collector("collect-fx", "helias_collectors.handler.fx_handler", "rate(1 hour)"),
    # Mock traffic for the estate's apps, rolled forward hourly (backfill.roll).
    Collector("mock-traffic", "helias_collectors.handler.mock_handler", "rate(1 hour)"),
    Collector("refresh-medallion", "helias_collectors.handler.medallion_handler", SCHEDULE, athena=True),
    Collector("load-aws-cur", "helias_collectors.handler.aws_cur_handler", None, sweep=True, dead_letter=True),
    Collector(
        "load-azure-focus", "helias_collectors.handler.azure_handler", None, azure=True, sweep=True, dead_letter=True
    ),
)


def _policy(statements: list[dict[str, object]]) -> str:
    return json.dumps({"Version": "2012-10-17", "Statement": statements})


def _image() -> pulumi.Output[str]:
    """Build and push the image; return repo@sha256:... (Lambda rejects tag@digest refs)."""
    repo = aws.ecr.Repository(
        "collectors", name="helias-billing-collectors", force_delete=True, image_tag_mutability="MUTABLE", tags=TAGS
    )
    auth = aws.ecr.get_authorization_token_output(registry_id=repo.registry_id)
    image = docker_build.Image(
        "collectors",
        context={"location": str(CONTEXT)},
        platforms=[docker_build.Platform.LINUX_ARM64],
        tags=[repo.repository_url.apply(lambda url: f"{url}:latest")],
        # Lambda accepts a single-platform Docker v2 manifest only: no OCI index, no attestations.
        exports=[{"registry": {"oci_media_types": False, "push": True}}],
        push=False,
        registries=[{"address": repo.repository_url, "username": auth.user_name, "password": auth.password}],
    )
    return pulumi.Output.concat(repo.repository_url, "@", image.digest)


def _athena_policy(role: aws.iam.Role, analytics: Analytics, account: str, region: str) -> None:
    """Athena in the workgroup, Glue metadata of the S3 Tables catalog, and query results."""
    glue = f"arn:aws:glue:{region}:{account}"
    aws.iam.RolePolicy(
        "collectors-athena",
        role=role.id,
        policy=pulumi.Output.all(analytics.workgroup.arn, analytics.results.arn).apply(
            lambda a: _policy(
                [
                    {
                        "Effect": "Allow",
                        "Action": ["athena:StartQueryExecution", "athena:GetQueryExecution",
                                   "athena:GetQueryResults", "athena:StopQueryExecution", "athena:GetWorkGroup"],
                        "Resource": a[0],
                    },
                    {
                        "Effect": "Allow",
                        "Action": ["glue:GetCatalog", "glue:GetCatalogs", "glue:GetDatabase", "glue:GetDatabases",
                                   "glue:GetTable", "glue:GetTables", "glue:UpdateTable", "glue:GetPartitions"],
                        "Resource": [f"{glue}:catalog", f"{glue}:catalog/s3tablescatalog",
                                     f"{glue}:catalog/s3tablescatalog/*",
                                     f"{glue}:database/s3tablescatalog/*", f"{glue}:table/s3tablescatalog/*"],
                    },
                    {
                        "Effect": "Allow",
                        "Action": ["s3:GetObject", "s3:PutObject", "s3:ListBucket", "s3:GetBucketLocation",
                                   "s3:AbortMultipartUpload", "s3:ListMultipartUploadParts"],
                        "Resource": [a[1], f"{a[1]}/*"],
                    },
                    # Athena asks Lake Formation for data access even in IAM mode; IAM still decides.
                    {"Effect": "Allow", "Action": "lakeformation:GetDataAccess", "Resource": "*"},
                ]
            )
        ),
    )  # fmt: skip


def _role(
    lake: Lake, secrets: list[aws.secretsmanager.Secret], self_invoke: list[str], dlq: aws.sqs.Queue
) -> aws.iam.Role:
    role = aws.iam.Role(
        "collectors",
        name="helias-billing-collectors",
        assume_role_policy=_policy(
            [{"Effect": "Allow", "Principal": {"Service": "lambda.amazonaws.com"}, "Action": "sts:AssumeRole"}]
        ),
        tags=TAGS,
    )
    aws.iam.RolePolicyAttachment(
        "collectors-logs", role=role.name, policy_arn="arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
    )
    aws.iam.RolePolicy(
        "collectors-access",
        role=role.id,
        policy=pulumi.Output.all(lake.landing.arn, lake.table_bucket.arn, dlq.arn, *[s.arn for s in secrets]).apply(
            lambda a: _policy(  # self_invoke: Lambdas that hand slow work to an async copy of themselves
                [
                    {
                        "Effect": "Allow",
                        # Versions: every version of _dims/* is the registry's history (history.py).
                        "Action": ["s3:GetObject", "s3:PutObject", "s3:ListBucket", "s3:GetObjectVersion",
                                   "s3:ListBucketVersions"],
                        "Resource": [a[0], f"{a[0]}/*"],
                    },
                    {"Effect": "Allow", "Action": "cloudwatch:PutMetricData", "Resource": "*",
                     "Condition": {"StringEquals": {"cloudwatch:namespace": "Helias/Billing"}}},
                    # Lambda async on-failure destination (failed event loads).
                    {"Effect": "Allow", "Action": "sqs:SendMessage", "Resource": a[2]},
                    # Releasing the per-collector run lock (helias_collectors/lock.py); landing data stays undeletable.
                    {"Effect": "Allow", "Action": "s3:DeleteObject", "Resource": f"{a[0]}/_locks/*"},
                    {"Effect": "Allow", "Action": "s3tables:*", "Resource": [a[1], f"{a[1]}/*"]},
                    {"Effect": "Allow", "Action": "secretsmanager:GetSecretValue", "Resource": list(a[3:])},
                    {"Effect": "Allow", "Action": "lambda:InvokeFunction", "Resource": self_invoke},
                ]
            )
        ),
    )  # fmt: skip
    return role


def build(
    lake: Lake, azure: AzureSource, analytics: Analytics
) -> tuple[dict[str, aws.lambda_.Function], aws.sqs.Queue]:
    secrets = [
        aws.secretsmanager.Secret(
            name, name=name, description=f"Admin API key for {name.split('/')[1]}", recovery_window_in_days=7, tags=TAGS
        )
        for name in SECRETS
    ]
    image_uri = _image()
    account = aws.get_caller_identity().account_id
    region = aws.get_region().region
    self_invoke = [f"arn:aws:lambda:{region}:{account}:function:{c.name}" for c in COLLECTORS if c.azure]
    # Dead letters: failed async event loads and failed scheduled invocations, kept 14 days (alarmed).
    dlq = aws.sqs.Queue(
        "collectors-dlq", name="helias-billing-dlq", message_retention_seconds=14 * 86400,
        sqs_managed_sse_enabled=True, tags=TAGS,
    )  # fmt: skip
    role = _role(lake, [*secrets, azure.secret], self_invoke, dlq)
    _athena_policy(role, analytics, account, region)
    scheduler_role = aws.iam.Role(
        "collectors-scheduler",
        name="helias-billing-collectors-scheduler",
        assume_role_policy=_policy(
            [{"Effect": "Allow", "Principal": {"Service": "scheduler.amazonaws.com"}, "Action": "sts:AssumeRole"}]
        ),
        tags=TAGS,
    )

    gcp = pulumi.StackReference(GCP_STACK)
    gcp_env = {
        "GCP_CREDENTIAL_CONFIG": gcp.get_output("billing_reader_credential_config"),
        "GCP_BILLING_DATASETS": gcp.get_output("billing_export_tables_datasets"),
        "GCP_JOB_PROJECT": gcp.get_output("billing_reader_job_project"),
    }
    functions: dict[str, aws.lambda_.Function] = {}
    for c in COLLECTORS:
        log_group = aws.cloudwatch.LogGroup(c.name, name=f"/aws/lambda/{c.name}", retention_in_days=30, tags=TAGS)
        fn = aws.lambda_.Function(
            c.name,
            name=c.name,
            package_type="Image",
            image_uri=image_uri,
            image_config={"commands": [c.handler]},
            architectures=["arm64"],
            role=role.arn,
            timeout=600,
            memory_size=2048,
            environment={
                "variables": {
                    "TABLE_BUCKET_ARN": lake.table_bucket.arn,
                    "LANDING_BUCKET": lake.landing.bucket,
                    "NAMESPACE": lake.namespace,
                }
                | (gcp_env if c.gcp else {})
                | (azure.env if c.azure else {})
                | (
                    {
                        "ATHENA_WORKGROUP": analytics.workgroup.name,
                        "ATHENA_RESULTS_BUCKET": analytics.results.bucket,
                        "DIMS_KEY": DIMS_KEY,
                        "AZURE_SAS_EXPIRY": SAS_EXPIRY,
                        "HISTORY_START": HISTORY_START,
                    }
                    if c.athena
                    else {}
                )
            },
            tags=TAGS,
            opts=pulumi.ResourceOptions(depends_on=[log_group]),
        )
        functions[c.name] = fn
        if c.schedule:
            aws.scheduler.Schedule(
                c.name,
                name=c.name,
                schedule_expression=c.schedule,
                flexible_time_window={"mode": "OFF"},
                target={
                    "arn": fn.arn,
                    "role_arn": scheduler_role.arn,
                    "retry_policy": {"maximum_retry_attempts": 0},
                    "dead_letter_config": {"arn": dlq.arn},
                },
            )
        if c.sweep:
            aws.scheduler.Schedule(
                f"{c.name}-sweep",
                name=f"{c.name}-sweep",
                schedule_expression="rate(1 hour)",
                flexible_time_window={"mode": "OFF"},
                target={
                    "arn": fn.arn,
                    "role_arn": scheduler_role.arn,
                    "input": json.dumps({"sweep": True}),
                    "retry_policy": {"maximum_retry_attempts": 0},
                    "dead_letter_config": {"arn": dlq.arn},
                },
            )
        if c.dead_letter:
            aws.lambda_.FunctionEventInvokeConfig(
                f"{c.name}-async",
                function_name=fn.name,
                maximum_retry_attempts=2,
                maximum_event_age_in_seconds=6 * 3600,
                destination_config={"on_failure": {"destination": dlq.arn}},
            )

    aws.iam.RolePolicy(
        "collectors-scheduler-invoke",
        role=scheduler_role.id,
        policy=pulumi.Output.all(*[f.arn for f in functions.values()]).apply(
            lambda arns: _policy([{"Effect": "Allow", "Action": "lambda:InvokeFunction", "Resource": list(arns)}])
        ),
    )
    aws.iam.RolePolicy(
        "collectors-scheduler-dlq",
        role=scheduler_role.id,
        policy=dlq.arn.apply(lambda arn: _policy([{"Effect": "Allow", "Action": "sqs:SendMessage", "Resource": arn}])),
    )

    # CUR: the manifest is written last, so it marks a complete delivery.
    cur = functions["load-aws-cur"]
    allow = aws.lambda_.Permission(
        "load-aws-cur-from-s3",
        action="lambda:InvokeFunction",
        function=cur.name,
        principal="s3.amazonaws.com",
        source_arn=lake.landing.arn,
    )
    aws.s3.BucketNotification(
        "landing-cur-manifests",
        bucket=lake.landing.id,
        lambda_functions=[
            {
                "lambda_function_arn": cur.arn,
                "events": ["s3:ObjectCreated:*"],
                "filter_prefix": f"{CUR_PREFIX}/",
                "filter_suffix": "Manifest.json",
            }
        ],
        opts=pulumi.ResourceOptions(depends_on=[allow]),
    )

    pulumi.export("collector_image", image_uri)
    pulumi.export("collector_functions", [c.name for c in COLLECTORS])
    pulumi.export("admin_key_secrets", list(SECRETS))
    return functions, dlq
