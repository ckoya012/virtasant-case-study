"""GCP equivalent of an S3 bucket: a private, versioned Cloud Storage bucket for billing exports."""

import pulumi
import pulumi_gcp as gcp


def build() -> gcp.storage.Bucket:
    config = pulumi.Config()
    prefix = config.get("bucketPrefix") or "helias-billing-exports"
    labels = {"project": pulumi.get_project(), "stack": pulumi.get_stack(), "managed-by": "pulumi"}

    # Pulumi auto-names the bucket "<prefix>-<random>" so it is globally unique.
    # Google encrypts objects at rest by default with Google-managed keys.
    bucket = gcp.storage.Bucket(
        prefix,
        location=config.get("location") or "US",
        storage_class="STANDARD",
        uniform_bucket_level_access=True,
        public_access_prevention="enforced",
        versioning={"enabled": True},
        labels=labels,
    )

    pulumi.export("bucket_name", bucket.name)
    pulumi.export("bucket_url", bucket.url)
    return bucket
