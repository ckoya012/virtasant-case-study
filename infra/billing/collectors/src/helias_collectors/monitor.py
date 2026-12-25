"""Freshness and liveness, every refresh run (Iceberg metadata and S3 only: no Athena).

    DataAgeHours{Source}         hours since the source's bronze table last changed; alarmed
                                 against the source's SLA (sources.py freshness_hours)
    HeartbeatAgeMinutes{Collector}
                                 minutes since the collector last finished a run; alarmed
                                 (sources.py HEARTBEATS): the collector itself is broken
    CredentialDaysLeft{Credential}
                                 days until a credential expires (the Azure export SAS)

Also writes gold.pipeline_health (one row per source and collector) at most hourly.
"""

import json
import os
from datetime import UTC, date, datetime
from typing import Final

import boto3
import pyarrow as pa
from botocore.exceptions import ClientError
from pyiceberg.exceptions import NoSuchTableError

from helias_collectors import contracts, lake, state
from helias_collectors.sources import HEARTBEATS, SOURCES

NAMESPACE: Final = lake.METRICS_NAMESPACE
SAS_EXPIRY: Final = os.environ.get("AZURE_SAS_EXPIRY", "")  # ISO date, from billing/components/azure_focus.py
HEALTH_EVERY_S: Final = 3600


def _heartbeat(name: str) -> datetime | None:
    try:
        body = boto3.client("s3").get_object(
            Bucket=lake.LANDING_BUCKET, Key=f"{lake.STATE_PREFIX}heartbeat/{name}.json"
        )["Body"]
    except ClientError:
        return None
    return datetime.fromisoformat(json.loads(body.read())["at"])


def run() -> int:
    now = datetime.now(UTC)
    metrics: list[dict] = []
    health: list[dict] = []
    cat = lake.catalog()
    for src in SOURCES:
        try:
            snap = cat.load_table((lake.NAMESPACE, src.table)).current_snapshot()
        except NoSuchTableError:
            snap = None
        at = datetime.fromtimestamp(snap.timestamp_ms / 1000, UTC) if snap else None
        age = (now - at).total_seconds() / 3600 if at else 1e6
        metrics.append(
            {
                "MetricName": "DataAgeHours",
                "Dimensions": [{"Name": "Source", "Value": src.table}],
                "Value": age,
                "Unit": "None",
            }
        )
        sla = float(src.freshness_hours or 0)
        health.append(
            {
                "source": src.table,
                "kind": "data",
                "last_commit_at": at,
                "age_hours": age,
                "sla_hours": sla,
                "status": "ok" if not sla or age <= sla else "stale",
                "checked_at": now,
            }
        )
    for name, limit in HEARTBEATS.items():
        beat = _heartbeat(name)
        minutes = (now - beat).total_seconds() / 60 if beat else 1e6
        metrics.append(
            {
                "MetricName": "HeartbeatAgeMinutes",
                "Dimensions": [{"Name": "Collector", "Value": name}],
                "Value": minutes,
                "Unit": "None",
            }
        )
        health.append(
            {
                "source": name,
                "kind": "collector",
                "last_commit_at": beat,
                "age_hours": minutes / 60,
                "sla_hours": limit / 60,
                "status": "ok" if minutes <= limit else "stale",
                "checked_at": now,
            }
        )
    if SAS_EXPIRY:
        days = (date.fromisoformat(SAS_EXPIRY[:10]) - now.date()).days
        metrics.append(
            {
                "MetricName": "CredentialDaysLeft",
                "Dimensions": [{"Name": "Credential", "Value": "azure-export-sas"}],
                "Value": days,
                "Unit": "None",
            }
        )
    cw = boto3.client("cloudwatch")
    for i in range(0, len(metrics), 20):  # PutMetricData takes up to 1000, keep requests small
        cw.put_metric_data(Namespace=NAMESPACE, MetricData=metrics[i : i + 20])

    last = state.load("pipeline_health").get("at")
    if not last or (now - datetime.fromisoformat(last)).total_seconds() >= HEALTH_EVERY_S:
        try:
            table = cat.load_table((lake.GOLD, "pipeline_health"))
        except NoSuchTableError:
            table = cat.create_table(
                (lake.GOLD, "pipeline_health"), schema=contracts.PIPELINE_HEALTH, properties=lake.TABLE_PROPERTIES
            )
        table.overwrite(pa.Table.from_pylist(health, schema=contracts.PIPELINE_HEALTH))
        state.save("pipeline_health", {"at": now.isoformat()})
    return len(metrics)
