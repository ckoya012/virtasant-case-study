"""Cost Management export: FOCUS cost, daily, Parquet, into the billing-exports container.

    Scope      the billing profile (covers every Helias subscription on the bill,
               including ones created later), derived from the registry billing_scope
    Dataset    FocusCost 1.0, daily granularity, month to date
    Delivery   billing-exports/focus/<export>/<YYYYMMDD-YYYYMMDD>/<run-id>/
               part_*.snappy.parquet + manifest.json (partition_data)
    Overwrite  each run replaces the month's previous report
    Exports    helias-focus-daily (month to date, daily) and helias-focus-lastmonth (last month, monthly)

The billing/ stack subscribes to BlobCreated on manifest.json (Event Grid) and
loads each report into raw.azure_costs. The Microsoft.CostManagementExports
resource provider must be registered in the storage subscription (one-time CLI,
see README); Pulumi cannot register providers with azure-native.
"""

from typing import TYPE_CHECKING, Final

import pulumi
import pulumi_azure_native_costmanagement_v20250301 as cm

if TYPE_CHECKING:
    from pulumi_azure_native import storage

EXPORT_NAME: Final = "helias-focus-daily"
# Azure keeps adjusting a month for a few days after it ends, and a month-to-date export moves
# on to the new month on the 1st: this second export re-delivers last month once a month so the
# final days and adjustments land (the loader replaces that billing period). Azure allows only a
# monthly schedule for TheLastMonth; it runs early in the month (docs: the 5th), when the month
# is close to final.
LAST_MONTH_EXPORT: Final = "helias-focus-lastmonth"
ROOT_FOLDER: Final = "focus"
FOCUS_VERSION: Final = "1.0"
# Exports need a recurrence start in the future at creation time; changing it later is a no-op diff.
SCHEDULE_FROM: Final = "2026-12-25T00:00:00Z"
SCHEDULE_TO: Final = "2030-12-31T00:00:00Z"


def billing_profile_scope(billing_scope: str) -> str:
    """The billing profile above an invoice section scope:
    '.../billingAccounts/A/billingProfiles/P/invoiceSections/I' -> '.../billingAccounts/A/billingProfiles/P'.
    """
    return billing_scope.split("/invoiceSections/", 1)[0]


def build(billing_scope: str, account: storage.StorageAccount, container: storage.BlobContainer) -> None:
    scope = billing_profile_scope(billing_scope)
    for name, timeframe, recurrence, what in (
        (EXPORT_NAME, cm.costmanagement.TimeframeType.MONTH_TO_DATE, cm.costmanagement.RecurrenceType.DAILY,
         "daily, month to date"),
        (LAST_MONTH_EXPORT, cm.costmanagement.TimeframeType.THE_LAST_MONTH, cm.costmanagement.RecurrenceType.MONTHLY,
         "monthly, last month (late adjustments)"),
    ):  # fmt: skip
        _export(
            name, timeframe=timeframe, recurrence=recurrence, what=what, scope=scope, account=account,
            container=container,
        )  # fmt: skip
    pulumi.export("cost_export_name", EXPORT_NAME)
    pulumi.export("cost_export_names", [EXPORT_NAME, LAST_MONTH_EXPORT])
    pulumi.export("cost_export_scope", scope)
    pulumi.export("cost_export_root", ROOT_FOLDER)


def _export(
    name: str,
    *,
    timeframe: cm.costmanagement.TimeframeType,
    recurrence: cm.costmanagement.RecurrenceType,
    what: str,
    scope: str,
    account: storage.StorageAccount,
    container: storage.BlobContainer,
) -> None:
    cm.costmanagement.Export(
        name,
        export_name=name,
        scope=scope,
        export_description=f"Helias FOCUS cost, {what} -> bronze.azure_costs",
        definition={
            "type": cm.costmanagement.ExportType.FOCUS_COST,
            "timeframe": timeframe,
            "data_set": {
                "granularity": cm.costmanagement.GranularityType.DAILY,
                "configuration": {"data_version": FOCUS_VERSION},
            },
        },
        delivery_info={
            "destination": {
                "type": cm.costmanagement.DestinationType.AZURE_BLOB,
                "resource_id": account.id,
                "container": container.name,
                "root_folder_path": ROOT_FOLDER,
            }
        },
        format=cm.costmanagement.FormatType.PARQUET,
        compression_mode=cm.costmanagement.CompressionModeType.SNAPPY,
        data_overwrite_behavior=cm.costmanagement.DataOverwriteBehaviorType.OVERWRITE_PREVIOUS_REPORT,
        partition_data=True,
        schedule={
            "status": cm.costmanagement.StatusType.ACTIVE,
            "recurrence": recurrence,
            "recurrence_period": {"from_": SCHEDULE_FROM, "to": SCHEDULE_TO},
        },
        opts=pulumi.ResourceOptions(ignore_changes=["schedule.recurrencePeriod.from"]),
    )
