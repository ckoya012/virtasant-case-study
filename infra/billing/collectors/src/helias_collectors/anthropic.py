"""Claude: Usage and Cost Analytics API -> raw.anthropic_cost, raw.anthropic_usage.

    GET /v1/organizations/analytics/cost     hourly buckets, by workspace, API key, model
    GET /v1/organizations/analytics/usage    hourly buckets, by workspace, API key, model

The API refreshes roughly every 4 hours and revises recent buckets, so every
run re-reads the last 48 hours and upserts on bucket + dimensions. Each row
records `data_refreshed_at` so you can tell how complete it was when written.
"""

import json
from datetime import timedelta
from typing import Final

import pyarrow as pa

from helias_collectors import http, lake, secrets, state

API: Final = "https://api.anthropic.com/v1/organizations/analytics"
SECRET: Final = "collectors/anthropic-admin-key"  # noqa: S105 - a Secrets Manager name
BETA: Final = "analytics-usage-cost-2026-08-24"
WINDOW: Final = timedelta(days=7)  # buckets keep being revised after the hour; re-read a week
GROUP_BY: Final = ("workspace_id", "api_key_id", "model")

TS = pa.timestamp("us", tz="UTC")
DIMENSIONS: Final = (
    pa.field("bucket_start", TS, nullable=False),
    pa.field("bucket_end", TS, nullable=False),
    pa.field("workspace_id", pa.string()),
    pa.field("api_key_id", pa.string()),
    pa.field("model", pa.string()),
    pa.field("data_refreshed_at", TS),
)

COST_SCHEMA: Final = lake.with_lineage(
    *DIMENSIONS,
    pa.field("amount", pa.float64()),  # in cents, as the Cost API reports it (lowest currency unit)
    pa.field("list_amount", pa.float64()),  # cents
    pa.field("currency", pa.string()),
    pa.field("requests", pa.int64()),
)

USAGE_SCHEMA: Final = lake.with_lineage(
    *DIMENSIONS,
    pa.field("uncached_input_tokens", pa.int64()),
    pa.field("cache_creation_5m_input_tokens", pa.int64()),
    pa.field("cache_creation_1h_input_tokens", pa.int64()),
    pa.field("cache_read_input_tokens", pa.int64()),
    pa.field("output_tokens", pa.int64()),
    pa.field("requests", pa.int64()),
)


def _headers() -> dict[str, str]:
    return {"x-api-key": secrets.get(SECRET), "anthropic-version": "2023-06-01", "anthropic-beta": BETA}


def _fetch(kind: str) -> tuple[list[http.Json], str | None, lake.datetime]:
    now = lake.now()
    start = (now - WINDOW).replace(hour=0, minute=0, second=0, microsecond=0)  # whole UTC days
    params = [
        ("starting_at", f"{start:%Y-%m-%dT%H:%M:%SZ}"),
        ("ending_at", f"{now:%Y-%m-%dT%H:%M:%SZ}"),
        ("time_bucket_width", "1h"),
        ("order_by", "time"),
        ("limit", "1000"),
        *(("group_by[]", g) for g in GROUP_BY),
    ]
    pages = list(http.pages(f"{API}/{kind}", params, _headers()))
    rows = [row for p in pages for row in p.get("data", [])]
    return rows, (pages[-1].get("data_refreshed_at") if pages else None), start


def _when(value: str | None) -> lake.datetime | None:
    return lake.datetime.fromisoformat(value) if value else None


def _base(row: http.Json, refreshed: str | None, now: lake.datetime, landed: str) -> lake.Row:
    group = row.get("group") or {}
    return {
        "bucket_start": _when(row["starting_at"]),
        "bucket_end": _when(row["ending_at"]),
        "workspace_id": group.get("workspace_id"),
        "api_key_id": group.get("api_key_id"),
        "model": group.get("model"),
        "data_refreshed_at": _when(refreshed),
        "_row_key": state.row_key(row["starting_at"], *(group.get(g) for g in GROUP_BY)),
        "_ingested_at": now,
        "_source": landed,
        "raw": json.dumps(row, separators=(",", ":")),
    }


def collect(kind: str) -> int:
    """kind is "cost" or "usage"."""
    rows_in, refreshed, start = _fetch(kind)
    source = f"anthropic_{kind}"
    if state.digest(rows_in) == state.load(source).get("digest"):
        return 0
    now = lake.now()
    landed = lake.land("anthropic", kind, {"data": rows_in, "data_refreshed_at": refreshed}, now)

    rows: list[lake.Row] = []
    for row in rows_in:
        base = _base(row, refreshed, now, landed)
        if kind == "cost":
            c = row.get("cost") or {}
            base |= {
                "amount": float(c["amount"]) if c.get("amount") is not None else None,
                "list_amount": float(c["list_amount"]) if c.get("list_amount") is not None else None,
                "currency": c.get("currency"),
                "requests": c.get("requests"),
            }
        else:
            u = row.get("usage") or {}
            cache = u.get("cache_creation") or {}
            base |= {
                "uncached_input_tokens": u.get("uncached_input_tokens"),
                "cache_creation_5m_input_tokens": cache.get("ephemeral_5m_input_tokens"),
                "cache_creation_1h_input_tokens": cache.get("ephemeral_1h_input_tokens"),
                "cache_read_input_tokens": u.get("cache_read_input_tokens"),
                "output_tokens": u.get("output_tokens"),
                "requests": u.get("requests"),
            }
        rows.append(base)

    schema = COST_SCHEMA if kind == "cost" else USAGE_SCHEMA
    written = lake.upsert(f"anthropic_{kind}", schema, rows, prune=lake.window("bucket_start", start))
    state.save(source, {"digest": state.digest(rows_in), "at": now.isoformat(), "rows": len(rows)})
    return written
