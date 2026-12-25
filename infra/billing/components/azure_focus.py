"""Azure cost export -> AWS: Event Grid webhook into the load-azure-focus Lambda.

    Secret collectors/azure-billing     {"sas": read/list SAS for billing-exports,
                                         "webhook_code": shared code Event Grid sends}
    Lambda URL load-azure-focus         public URL; the handler rejects calls without the code
    Event Grid system topic             on the export storage account (azure/ stack)
    Event subscription load-azure-focus BlobCreated on focus/**/manifest.json -> the URL

The export itself is in azure/components/cost_export.py; this stack only reads its
storage account through a StackReference, so references go one way (billing -> azure).
The SAS is valid SAS_START..SAS_EXPIRY: move both forward and `pulumi up` to rotate it.
"""

from dataclasses import dataclass
from typing import Final

import pulumi
import pulumi_aws as aws
import pulumi_azure_native as azure_native
import pulumi_random as random

from components.lake import TAGS

AZURE_STACK: Final = "organization/helias-storage-azure/prod"
SECRET_NAME: Final = "collectors/azure-billing"  # noqa: S105 - a secret name, not a value
FUNCTION: Final = "load-azure-focus"
# Fixed window: a moving start time would rewrite the secret on every `pulumi up`.
SAS_START: Final = "2026-12-24T00:00:00Z"
SAS_EXPIRY: Final = "2027-12-31T00:00:00Z"
BLOB_CREATED: Final = "Microsoft.Storage.BlobCreated"


@dataclass(frozen=True, slots=True)
class AzureSource:
    secret: aws.secretsmanager.Secret
    env: dict[str, pulumi.Input[str]]  # for the Lambda
    provider: azure_native.Provider
    resource_group: pulumi.Output[str]
    account_name: pulumi.Output[str]
    account_id: pulumi.Output[str]
    container: pulumi.Output[str]
    root: pulumi.Output[str]
    code: random.RandomPassword


def source() -> AzureSource:
    """Read access to the export container, stored for the Lambda. Created before the Lambda."""
    ref = pulumi.StackReference(AZURE_STACK)
    resource_group = ref.require_output("resource_group_name").apply(str)
    account_name = ref.require_output("storage_account_name").apply(str)
    account_id = ref.require_output("storage_account_id").apply(str)
    container = ref.require_output("container_name").apply(str)
    root = ref.require_output("cost_export_root").apply(str)
    provider = azure_native.Provider("azure", subscription_id=account_id.apply(lambda i: i.split("/")[2]))

    sas = azure_native.storage.list_storage_account_service_sas_output(
        account_name=account_name,
        resource_group_name=resource_group,
        canonicalized_resource=pulumi.Output.concat("/blob/", account_name, "/", container),
        resource=azure_native.storage.SignedResource.C,
        permissions="rl",
        protocols=azure_native.storage.HttpProtocol.HTTPS,
        shared_access_start_time=SAS_START,
        shared_access_expiry_time=SAS_EXPIRY,
        opts=pulumi.InvokeOutputOptions(provider=provider),
    ).service_sas_token
    code = random.RandomPassword("azure-webhook-code", length=40, special=False)

    secret = aws.secretsmanager.Secret(
        SECRET_NAME,
        name=SECRET_NAME,
        description="Azure cost export: container SAS (read/list) and Event Grid webhook code",
        recovery_window_in_days=7,
        tags=TAGS,
    )
    aws.secretsmanager.SecretVersion(
        f"{SECRET_NAME}-value",
        secret_id=secret.id,
        secret_string=pulumi.Output.json_dumps({"sas": sas, "webhook_code": code.result}),
    )
    container_url = pulumi.Output.concat("https://", account_name, ".blob.core.windows.net/", container)
    return AzureSource(
        secret=secret,
        env={"AZURE_SECRET": SECRET_NAME, "AZURE_CONTAINER_URL": container_url},
        provider=provider,
        resource_group=resource_group,
        account_name=account_name,
        account_id=account_id,
        container=container,
        root=root,
        code=code,
    )


def wire(src: AzureSource, fn: aws.lambda_.Function) -> None:
    """Function URL + Event Grid subscription. Event Grid validates the URL on creation,
    so this runs after the Lambda (with its handshake code) is deployed."""
    url = aws.lambda_.FunctionUrl(FUNCTION, function_name=fn.name, authorization_type="NONE")
    # Public function URLs need both permissions; the handler checks the shared code.
    allow = [
        aws.lambda_.Permission(
            f"{FUNCTION}-url-invoke-url",
            function=fn.name,
            action="lambda:InvokeFunctionUrl",
            principal="*",
            function_url_auth_type="NONE",
        ),
        aws.lambda_.Permission(
            f"{FUNCTION}-url-invoke",
            function=fn.name,
            action="lambda:InvokeFunction",
            principal="*",
            invoked_via_function_url=True,
        ),
    ]

    on_azure = pulumi.ResourceOptions(provider=src.provider)
    account = azure_native.storage.get_storage_account_output(
        account_name=src.account_name,
        resource_group_name=src.resource_group,
        opts=pulumi.InvokeOutputOptions(provider=src.provider),
    )
    topic = azure_native.eventgrid.SystemTopic(
        "billing-exports-events",
        system_topic_name="helias-billing-exports",
        resource_group_name=src.resource_group,
        location=account.location,
        source=src.account_id,
        topic_type="Microsoft.Storage.StorageAccounts",
        tags={"managed-by": "pulumi", "stack": f"{pulumi.get_project()}/{pulumi.get_stack()}"},
        opts=on_azure,
    )
    endpoint = pulumi.Output.secret(pulumi.Output.concat(url.function_url, "?code=", src.code.result))
    azure_native.eventgrid.SystemTopicEventSubscription(
        FUNCTION,
        event_subscription_name=FUNCTION,
        system_topic_name=topic.name,
        resource_group_name=src.resource_group,
        destination={"endpoint_type": "WebHook", "endpoint_url": endpoint, "max_events_per_batch": 10},
        filter={
            "included_event_types": [BLOB_CREATED],
            "subject_begins_with": pulumi.Output.concat(
                "/blobServices/default/containers/", src.container, "/blobs/", src.root, "/"
            ),
            "subject_ends_with": "manifest.json",
        },
        event_delivery_schema="EventGridSchema",
        retry_policy={"max_delivery_attempts": 30, "event_time_to_live_in_minutes": 1440},
        opts=pulumi.ResourceOptions.merge(on_azure, pulumi.ResourceOptions(depends_on=[url, *allow])),
    )
    pulumi.export("azure_webhook_url", url.function_url)
