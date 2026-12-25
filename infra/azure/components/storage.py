"""Azure equivalent of an S3 bucket: a Storage Account plus a private Blob container.

Azure splits the S3 bucket into two resources. The Storage Account holds the
global name, region, redundancy and security settings. The Blob container holds
the objects.
"""

import pulumi
from pulumi_azure_native import resources, storage


def build() -> tuple[storage.StorageAccount, storage.BlobContainer]:
    config = pulumi.Config()
    # Storage account names must be 3-24 lowercase letters and digits. Pulumi adds an
    # 8-character random suffix, so keep this prefix at 16 characters or fewer.
    account_prefix = config.get("accountPrefix") or "heliasbilling"
    container_name = config.get("containerName") or "billing-exports"
    tags = {"project": pulumi.get_project(), "stack": pulumi.get_stack(), "managed-by": "pulumi"}

    resource_group = resources.ResourceGroup("helias-storage-rg", tags=tags)

    # Azure encrypts data at rest by default with Microsoft-managed keys.
    account = storage.StorageAccount(
        account_prefix,
        resource_group_name=resource_group.name,
        kind=storage.Kind.STORAGE_V2,
        sku={"name": storage.SkuName.STANDARD_LRS},
        access_tier=storage.AccessTier.HOT,
        allow_blob_public_access=False,
        enable_https_traffic_only=True,
        minimum_tls_version=storage.MinimumTlsVersion.TLS1_2,
        tags=tags,
    )

    # Blob versioning, the equivalent of S3 bucket versioning.
    storage.BlobServiceProperties(
        f"{account_prefix}-blob-properties",
        resource_group_name=resource_group.name,
        account_name=account.name,
        blob_services_name="default",
        is_versioning_enabled=True,
    )

    container = storage.BlobContainer(
        container_name,
        container_name=container_name,
        resource_group_name=resource_group.name,
        account_name=account.name,
        public_access=storage.PublicAccess.NONE,
    )

    pulumi.export("resource_group_name", resource_group.name)
    pulumi.export("storage_account_name", account.name)
    pulumi.export("storage_account_id", account.id)
    pulumi.export("container_name", container.name)
    pulumi.export("container_url", pulumi.Output.concat(account.primary_endpoints.blob, container.name))
    return account, container
