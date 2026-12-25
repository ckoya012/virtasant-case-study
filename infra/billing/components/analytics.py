"""Athena over the S3 Tables raw zone, with IAM access control (no Lake Formation grants).

    Glue catalog s3tablescatalog          federated: every S3 table bucket in the account,
                                          IAM_ALLOWED_PRINCIPALS by default, so IAM alone
                                          decides who reads or writes
    S3 bucket helias-athena-results-<acct> query results, expire after 30 days
    Athena workgroup helias-billing        engine v3, results above enforced

Query raw tables as "s3tablescatalog/helias-billing".raw.<table>, and curated ones as
"s3tablescatalog/helias-billing".curated.<table>.
"""

from dataclasses import dataclass
from typing import Final

import pulumi
import pulumi_aws as aws

from components.lake import TAGS

S3TABLES_CATALOG: Final = "s3tablescatalog"
WORKGROUP: Final = "helias-billing"
# Default grant on new databases and tables: leave access control to IAM (no Lake Formation grants).
IAM_ALLOWED: Final = "IAM_ALLOWED_PRINCIPALS"


@dataclass(frozen=True, slots=True)
class Analytics:
    results: aws.s3.Bucket
    workgroup: aws.athena.Workgroup
    catalog: aws.glue.Catalog


def build() -> Analytics:
    account = aws.get_caller_identity().account_id
    region = aws.get_region().region
    catalog = aws.glue.Catalog(
        S3TABLES_CATALOG,
        name=S3TABLES_CATALOG,
        description="S3 Tables (all table buckets), IAM access control",
        federated_catalog={
            "identifier": f"arn:aws:s3tables:{region}:{account}:bucket/*",
            "connection_name": "aws:s3tables",
        },
        create_database_default_permissions=[
            {"principal": {"data_lake_principal_identifier": IAM_ALLOWED}, "permissions": ["ALL"]}
        ],
        create_table_default_permissions=[
            {"principal": {"data_lake_principal_identifier": IAM_ALLOWED}, "permissions": ["ALL"]}
        ],
        allow_full_table_external_data_access="True",
    )

    results = aws.s3.Bucket("athena-results", bucket=f"helias-athena-results-{account}", force_destroy=True, tags=TAGS)
    aws.s3.BucketPublicAccessBlock(
        "athena-results-public-access-block",
        bucket=results.id,
        block_public_acls=True,
        block_public_policy=True,
        ignore_public_acls=True,
        restrict_public_buckets=True,
    )
    aws.s3.BucketLifecycleConfiguration(
        "athena-results-expiry",
        bucket=results.id,
        rules=[{"id": "expire-results", "status": "Enabled", "filter": {}, "expiration": {"days": 30}}],
    )
    workgroup = aws.athena.Workgroup(
        WORKGROUP,
        name=WORKGROUP,
        description="Helias billing: raw zone and curated AI cost",
        force_destroy=True,
        configuration={
            "enforce_workgroup_configuration": True,
            "publish_cloudwatch_metrics_enabled": True,
            "engine_version": {"selected_engine_version": "Athena engine version 3"},
            "result_configuration": {
                "output_location": results.bucket.apply(lambda b: f"s3://{b}/results/"),
                "encryption_configuration": {"encryption_option": "SSE_S3"},
            },
        },
        tags=TAGS,
    )
    pulumi.export("athena_workgroup", workgroup.name)
    pulumi.export("athena_results_bucket", results.bucket)
    pulumi.export("athena_raw_tables", '"s3tablescatalog/helias-billing".raw')
    return Analytics(results=results, workgroup=workgroup, catalog=catalog)
