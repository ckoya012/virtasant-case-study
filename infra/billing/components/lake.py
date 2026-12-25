"""The raw zone's storage.

S3 bucket   helias-billing-landing-<account>   original files and API responses, as delivered
S3 Tables   helias-billing                     Iceberg tables (Parquet, zstd), the medallion tiers:
              namespace bronze                     typed 1:1 with each provider, written by the collectors
              namespace silver                     conformed lines + reference data (refresh-medallion)
              namespace gold                       business aggregates (refresh-medallion)
"""

from dataclasses import dataclass

import pulumi
import pulumi_aws as aws

TAGS = {"app-id": "billing-raw-zone", "team": "ai-platform", "cost-center": "cc-1300", "managed-by": "pulumi"}


TIERS = ("bronze", "silver", "gold")


@dataclass(frozen=True, slots=True)
class Lake:
    landing: aws.s3.Bucket
    table_bucket: aws.s3tables.TableBucket
    namespace: str


def build() -> Lake:
    account = aws.get_caller_identity().account_id
    landing = aws.s3.Bucket("landing", bucket=f"helias-billing-landing-{account}", tags=TAGS)
    aws.s3.BucketOwnershipControls(
        "landing-ownership", bucket=landing.id, rule={"object_ownership": "BucketOwnerEnforced"}
    )
    aws.s3.BucketPublicAccessBlock(
        "landing-public-access-block",
        bucket=landing.id,
        block_public_acls=True,
        block_public_policy=True,
        ignore_public_acls=True,
        restrict_public_buckets=True,
    )
    aws.s3.BucketVersioning("landing-versioning", bucket=landing.id, versioning_configuration={"status": "Enabled"})
    # Run state and locks are rewritten every few minutes: keep 7 days of their old versions.
    # Everything else (provider originals, and _dims/* whose versions are the registry's
    # history) keeps every version.
    aws.s3.BucketLifecycleConfiguration(
        "landing-lifecycle",
        bucket=landing.id,
        rules=[
            {"id": f"expire-old-{p}", "status": "Enabled", "filter": {"prefix": f"_{p}/"},
             "noncurrent_version_expiration": {"noncurrent_days": 7}}
            for p in ("state", "locks")
        ] + [{"id": "abort-incomplete-uploads", "status": "Enabled", "filter": {},
              "abort_incomplete_multipart_upload": {"days_after_initiation": 7}}],
    )  # fmt: skip
    aws.s3.BucketServerSideEncryptionConfiguration(
        "landing-sse",
        bucket=landing.id,
        rules=[{"apply_server_side_encryption_by_default": {"sse_algorithm": "AES256"}}],
    )

    table_bucket = aws.s3tables.TableBucket("tables", name="helias-billing")
    tiers = {t: aws.s3tables.Namespace(t, namespace=t, table_bucket_arn=table_bucket.arn) for t in TIERS}

    pulumi.export("landing_bucket", landing.bucket)
    pulumi.export("table_bucket_arn", table_bucket.arn)
    pulumi.export("namespace", tiers["bronze"].namespace)
    pulumi.export("medallion_namespaces", [n.namespace for n in tiers.values()])
    return Lake(landing=landing, table_bucket=table_bucket, namespace="bronze")
