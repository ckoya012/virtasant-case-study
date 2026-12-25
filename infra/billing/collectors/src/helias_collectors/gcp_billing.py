"""GCP: Cloud Billing detailed usage cost export (BigQuery) -> raw.gcp_billing.

Each billing account exports into its own dataset (the console only offers
projects billed to that account), one table each:

    <admin project>.helias_billing.gcp_billing_export_resource_v1_<MAIN_ACCOUNT>
    hl--ai-platform--prod.helias_billing.gcp_billing_export_resource_v1_<SECOND_ACCOUNT>

Query jobs run in GCP_JOB_PROJECT (billing-reader's own project); both datasets
are in the US multi-region, so one job can read either.

Export rows are immutable: Google adds rows (including corrections) and stamps
each with export_time. Every run reads, per table, the rows exported at or after the
table's watermark, lands them and appends them to Iceberg. The row key is a hash
of the row plus its occurrence among identical rows, so re-reading an overlap never
duplicates, and identical rows that are separate charges stay separate.

Credentials: Workload Identity Federation. The Lambda's AWS role is exchanged
at Google STS for a token impersonating billing-reader (see gcp/components/
billing_reader.py); no Google key exists anywhere.
"""

import json
import os
from functools import cache
from typing import Any, Final

import pyarrow as pa
from google.auth import aws
from google.auth.transport.requests import AuthorizedSession

from helias_collectors import lake, state

DATASETS: Final = [d for d in os.environ.get("GCP_BILLING_DATASETS", "").split(",") if d]  # project.dataset,...
JOB_PROJECT: Final = os.environ.get("GCP_JOB_PROJECT", "")
CREDENTIAL_CONFIG: Final = os.environ.get("GCP_CREDENTIAL_CONFIG", "")
TABLE_PREFIX: Final = "gcp_billing_export_resource_v1_"
BQ: Final = "https://bigquery.googleapis.com/bigquery/v2"
SCOPES: Final = ["https://www.googleapis.com/auth/bigquery.readonly", "https://www.googleapis.com/auth/cloud-platform"]
PAGE_ROWS: Final = 10_000
EPOCH: Final = "1970-01-01T00:00:00Z"

TS = pa.timestamp("us", tz="UTC")
SCHEMA: Final = lake.with_lineage(
    pa.field("billing_account_id", pa.string()),
    pa.field("invoice_month", pa.string()),
    pa.field("export_time", TS),
    pa.field("usage_start_time", TS),
    pa.field("usage_end_time", TS),
    pa.field("service_id", pa.string()),
    pa.field("service_description", pa.string()),
    pa.field("sku_id", pa.string()),
    pa.field("sku_description", pa.string()),
    pa.field("project_id", pa.string()),
    pa.field("project_name", pa.string()),
    pa.field("project_labels", pa.string()),  # JSON {key: value}
    pa.field("labels", pa.string()),  # JSON {key: value}: request labels (Vertex AI) and resource labels
    pa.field("location_region", pa.string()),
    pa.field("resource_name", pa.string()),
    pa.field("cost_type", pa.string()),
    pa.field("cost", pa.float64()),
    pa.field("currency", pa.string()),
    pa.field("credits_amount", pa.float64()),
    pa.field("usage_amount", pa.float64()),
    pa.field("usage_unit", pa.string()),
    pa.field("usage_amount_in_pricing_units", pa.float64()),
    pa.field("pricing_unit", pa.string()),
)

type Json = dict[str, Any]


@cache
def _session() -> AuthorizedSession:
    creds = aws.Credentials.from_info(json.loads(CREDENTIAL_CONFIG), scopes=SCOPES)
    return AuthorizedSession(creds)


def _tables(dataset: str) -> list[str]:
    """Export tables in project.dataset, as project.dataset.table (none before the first delivery)."""
    project, name = dataset.split(".", 1)
    resp = _session().get(f"{BQ}/projects/{project}/datasets/{name}/tables", params={"maxResults": 1000})
    resp.raise_for_status()
    ids = [t["tableReference"]["tableId"] for t in resp.json().get("tables", [])]
    return [f"{dataset}.{t}" for t in ids if t.startswith(TABLE_PREFIX)]


def _query(sql: str, params: list[Json]) -> list[Json]:
    """Run a query and return every row as the JSON object in its single column `j`."""
    s = _session()
    resp = s.post(
        f"{BQ}/projects/{JOB_PROJECT}/queries",
        json={"query": sql, "useLegacySql": False, "parameterMode": "NAMED", "queryParameters": params,
              "maxResults": PAGE_ROWS, "timeoutMs": 60_000},
    )  # fmt: skip
    resp.raise_for_status()
    page = resp.json()
    job = page["jobReference"]
    while not page.get("jobComplete"):
        page = s.get(
            f"{BQ}/projects/{JOB_PROJECT}/queries/{job['jobId']}", params={"location": job.get("location")}
        ).json()
    rows = [json.loads(r["f"][0]["v"]) for r in page.get("rows", [])]
    while token := page.get("pageToken"):
        page = s.get(
            f"{BQ}/projects/{JOB_PROJECT}/queries/{job['jobId']}",
            params={"pageToken": token, "maxResults": PAGE_ROWS, "location": job.get("location")},
        ).json()
        rows += [json.loads(r["f"][0]["v"]) for r in page.get("rows", [])]
    return rows


def _labels(pairs: list[Json] | None) -> str:
    return json.dumps({p.get("key"): p.get("value") for p in pairs or []}, separators=(",", ":"), sort_keys=True)


def _when(value: str | None) -> lake.datetime | None:
    return lake.datetime.fromisoformat(value.replace(" UTC", "+00:00")) if value else None


def _row(r: Json, now: lake.datetime, landed: str, occurrence: int) -> lake.Row:
    """occurrence: how many identical rows came before this one in the same read. The export
    can hold byte-identical rows that are separate charges; keying on the row alone would
    collapse them and undercount."""
    project, usage, svc, sku, loc = (r.get(k) or {} for k in ("project", "usage", "service", "sku", "location"))
    return {
        "billing_account_id": r.get("billing_account_id"),
        "invoice_month": (r.get("invoice") or {}).get("month"),
        "export_time": _when(r.get("export_time")),
        "usage_start_time": _when(r.get("usage_start_time")),
        "usage_end_time": _when(r.get("usage_end_time")),
        "service_id": svc.get("id"),
        "service_description": svc.get("description"),
        "sku_id": sku.get("id"),
        "sku_description": sku.get("description"),
        "project_id": project.get("id"),
        "project_name": project.get("name"),
        "project_labels": _labels(project.get("labels")),
        "labels": _labels(r.get("labels")),
        "location_region": loc.get("region"),
        "resource_name": (r.get("resource") or {}).get("name"),
        "cost_type": r.get("cost_type"),
        "cost": r.get("cost"),
        "currency": r.get("currency"),
        "credits_amount": sum(c.get("amount") or 0 for c in r.get("credits") or []),
        "usage_amount": usage.get("amount"),
        "usage_unit": usage.get("unit"),
        "usage_amount_in_pricing_units": usage.get("amount_in_pricing_units"),
        "pricing_unit": usage.get("pricing_unit"),
        "_row_key": state.row_key(json.dumps(r, sort_keys=True, separators=(",", ":")), occurrence),
        "_ingested_at": now,
        "_source": landed,
        "raw": json.dumps(r, separators=(",", ":")),
    }


def collect() -> int:
    if not (DATASETS and JOB_PROJECT and CREDENTIAL_CONFIG):
        return 0
    written = 0
    for table in [t for d in DATASETS for t in _tables(d)]:
        account = table.rsplit(".", 1)[1].removeprefix(TABLE_PREFIX)
        source = f"gcp_billing_{account}"
        previous = state.load(source)
        watermark = previous.get("export_time", EPOCH)
        # Inclusive (>=): rows sharing the watermark's export_time but written in a later batch
        # are still read. Re-read rows are harmless: their row key (content + occurrence) makes
        # them unchanged upserts.
        sql = (
            f"SELECT TO_JSON_STRING(t) AS j FROM `{table}` AS t "  # noqa: S608 - table names come from the API
            "WHERE t.export_time >= TIMESTAMP(@wm) ORDER BY t.export_time"
        )
        rows = _query(
            sql, [{"name": "wm", "parameterType": {"type": "STRING"}, "parameterValue": {"value": watermark}}]
        )
        if not rows:
            continue
        # Nothing newer, and no new rows at the watermark: everything here was loaded last time.
        at_watermark = sum(r["export_time"] == watermark for r in rows)
        if len(rows) == at_watermark and at_watermark == previous.get("at_watermark"):
            continue
        now = lake.now()
        landed = lake.land("gcp", f"billing/{account}", rows, now)
        seen: dict[str, int] = {}
        out: list[lake.Row] = []
        for r in rows:
            body = json.dumps(r, sort_keys=True, separators=(",", ":"))
            seen[body] = seen.get(body, -1) + 1
            out.append(_row(r, now, landed, seen[body]))
        written += lake.upsert("gcp_billing", SCHEMA, out)
        newest = max(rows, key=lambda r: r["export_time"])["export_time"]
        state.save(source, {
            "export_time": newest, "at_watermark": sum(r["export_time"] == newest for r in rows),
            "at": now.isoformat(), "rows": len(rows),
        })  # fmt: skip
    return written
