"""AWS CUR 2.0 through Data Exports, written natively to the landing bucket.

    landing/aws/cur/helias-cur2/data/BILLING_PERIOD=YYYY-MM/*.parquet      the data
    landing/aws/cur/helias-cur2/metadata/BILLING_PERIOD=YYYY-MM/*Manifest.json

AWS refreshes the current month up to three times a day, overwriting the period
each time. The manifest landing triggers the loader (collectors.py). All 116 CUR
2.0 columns are exported (cur_columns.json, from `aws bcm-data-exports get-table`),
hourly, with resource IDs, so the raw zone keeps everything the provider gives.
"""

import json
from pathlib import Path
from typing import Final

import pulumi
import pulumi_aws as aws

from components.lake import TAGS, Lake

EXPORT: Final = "helias-cur2"
PREFIX: Final = "aws/cur"
COLUMNS: Final[list[str]] = json.loads((Path(__file__).parent / "cur_columns.json").read_text())


# Cost allocation tags CUR carries in resource_tags. Inactive tags are dropped, so the
# Helias tags are activated here: resource tags (inference profiles, Lambda, ...),
# account tags (team env accounts) and IAM principal tags (each Bedrock key's user).
COST_ALLOCATION_TAGS: Final = (
    "app-id", "cost-center", "env", "team",
    "accountTag/cost-center", "accountTag/env", "accountTag/team",
    "iamPrincipal/app-id",
)  # fmt: skip


def _activate_cost_allocation_tags() -> None:
    for key in COST_ALLOCATION_TAGS:
        aws.costexplorer.CostAllocationTag(f"cost-allocation-tag-{key.replace('/', '-')}", tag_key=key, status="Active")


def build(lake: Lake) -> aws.bcmdata.Export:
    account = aws.get_caller_identity().account_id
    region = aws.get_region().region
    # The Data Exports and legacy CUR services write as these principals.
    policy = aws.s3.BucketPolicy(
        "landing-cur-delivery",
        bucket=lake.landing.id,
        policy=lake.landing.arn.apply(
            lambda arn: json.dumps(
                {
                    "Version": "2012-10-17",
                    "Statement": [
                        {
                            "Sid": "DataExportsDelivery",
                            "Effect": "Allow",
                            "Principal": {
                                "Service": ["billingreports.amazonaws.com", "bcm-data-exports.amazonaws.com"]
                            },
                            "Action": ["s3:PutObject", "s3:GetBucketPolicy"],
                            "Resource": [arn, f"{arn}/*"],
                            "Condition": {
                                "StringLike": {
                                    "aws:SourceArn": [
                                        f"arn:aws:cur:{region}:{account}:definition/*",
                                        f"arn:aws:bcm-data-exports:{region}:{account}:export/*",
                                    ]
                                },
                                "StringEquals": {"aws:SourceAccount": account},
                            },
                        }
                    ],
                }
            )
        ),
    )
    export = aws.bcmdata.Export(
        EXPORT,
        export={
            "name": EXPORT,
            "description": "Helias CUR 2.0, hourly with resource IDs, for the billing raw zone",
            "data_queries": [
                {
                    # Columns come from AWS's own table schema, not user input.
                    "query_statement": f"SELECT {', '.join(COLUMNS)} FROM COST_AND_USAGE_REPORT",  # noqa: S608
                    "table_configurations": {
                        "COST_AND_USAGE_REPORT": {
                            "TIME_GRANULARITY": "HOURLY",
                            "INCLUDE_RESOURCES": "TRUE",
                            "INCLUDE_MANUAL_DISCOUNT_COMPATIBILITY": "FALSE",
                            "INCLUDE_SPLIT_COST_ALLOCATION_DATA": "FALSE",
                            # AWS fills this in; declaring it keeps Pulumi from seeing drift.
                            "BILLING_VIEW_ARN": f"arn:aws:billing::{account}:billingview/primary",
                        }
                    },
                }
            ],
            "destination_configurations": [
                {
                    "s3_destinations": [
                        {
                            "s3_bucket": lake.landing.bucket,
                            "s3_prefix": PREFIX,
                            "s3_region": region,
                            "s3_output_configurations": [
                                {
                                    "compression": "PARQUET",
                                    "format": "PARQUET",
                                    "output_type": "CUSTOM",
                                    "overwrite": "OVERWRITE_REPORT",
                                }
                            ],
                        }
                    ]
                }
            ],
            "refresh_cadences": [{"frequency": "SYNCHRONOUS"}],
        },
        tags=TAGS,
        opts=pulumi.ResourceOptions(depends_on=[policy]),
    )
    _activate_cost_allocation_tags()
    pulumi.export("cur_export_arn", export.export.apply(lambda e: e.export_arn if e else None))
    return export
