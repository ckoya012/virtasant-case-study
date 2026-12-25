"""Private, versioned, encrypted S3 bucket for Helias AI cost data (billing exports)."""

import pulumi
import pulumi_aws as aws


def build() -> aws.s3.Bucket:
    prefix = pulumi.Config().get("bucketPrefix") or "helias-billing-exports"
    tags = {"project": pulumi.get_project(), "stack": pulumi.get_stack(), "managed-by": "pulumi"}

    # Pulumi auto-names the bucket "<prefix>-<random>" so it is globally unique.
    bucket = aws.s3.Bucket(prefix, tags=tags)

    # Bucket owner owns every object; ACLs are disabled.
    aws.s3.BucketOwnershipControls(
        f"{prefix}-ownership",
        bucket=bucket.id,
        rule={"object_ownership": "BucketOwnerEnforced"},
    )
    aws.s3.BucketPublicAccessBlock(
        f"{prefix}-public-access-block",
        bucket=bucket.id,
        block_public_acls=True,
        block_public_policy=True,
        ignore_public_acls=True,
        restrict_public_buckets=True,
    )
    aws.s3.BucketVersioning(
        f"{prefix}-versioning",
        bucket=bucket.id,
        versioning_configuration={"status": "Enabled"},
    )
    aws.s3.BucketServerSideEncryptionConfiguration(
        f"{prefix}-sse",
        bucket=bucket.id,
        rules=[{"apply_server_side_encryption_by_default": {"sse_algorithm": "AES256"}}],
    )

    pulumi.export("bucket_name", bucket.bucket)
    pulumi.export("bucket_arn", bucket.arn)
    pulumi.export("bucket_url", bucket.bucket.apply(lambda name: f"s3://{name}"))
    return bucket
