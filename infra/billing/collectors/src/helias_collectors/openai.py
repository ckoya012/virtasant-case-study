"""OpenAI: Costs API and Usage API -> raw.openai_costs, raw.openai_usage.

    GET /v1/organization/costs                 daily buckets, by project, line item and API key
    GET /v1/organization/usage/{endpoint}      hourly buckets, by project, API key, model, batch, tier

Every run re-reads a rolling window (late adjustments land in already-closed
buckets) and upserts on a key built from the bucket and its dimensions.
"""

import json
from datetime import timedelta
from typing import Final

import pyarrow as pa

from helias_collectors import http, lake, secrets, state

API: Final = "https://api.openai.com/v1/organization"
SECRET: Final = "collectors/openai-admin-key"  # noqa: S105 - a Secrets Manager name
COST_WINDOW: Final = timedelta(days=7)  # daily buckets; revised for days after usage
USAGE_WINDOW: Final = timedelta(days=7)  # hourly buckets
# Usage endpoint -> its group_by dimensions (only completions supports batch).
USAGE_ENDPOINTS: Final = {
    "completions": ("project_id", "api_key_id", "model", "batch"),
    "embeddings": ("project_id", "api_key_id", "model"),
    "images": ("project_id", "api_key_id", "model"),
    "audio_speeches": ("project_id", "api_key_id", "model"),
    "audio_transcriptions": ("project_id", "api_key_id", "model"),
}

TS = pa.timestamp("us", tz="UTC")

COSTS_SCHEMA: Final = lake.with_lineage(
    pa.field("bucket_start", TS, nullable=False),
    pa.field("bucket_end", TS, nullable=False),
    pa.field("organization_id", pa.string()),
    pa.field("project_id", pa.string()),
    pa.field("project_name", pa.string()),
    pa.field("api_key_id", pa.string()),
    pa.field("line_item", pa.string()),
    pa.field("model", pa.string()),
    pa.field("token_type", pa.string()),
    pa.field("quantity", pa.float64()),
    pa.field("quantity_unit", pa.string()),
    pa.field("amount", pa.float64()),
    pa.field("list_amount", pa.float64()),
    pa.field("currency", pa.string()),
)

USAGE_SCHEMA: Final = lake.with_lineage(
    pa.field("bucket_start", TS, nullable=False),
    pa.field("bucket_end", TS, nullable=False),
    pa.field("endpoint", pa.string(), nullable=False),
    pa.field("project_id", pa.string()),
    pa.field("api_key_id", pa.string()),
    pa.field("model", pa.string()),
    pa.field("batch", pa.bool_()),
    pa.field("service_tier", pa.string()),
    pa.field("input_tokens", pa.int64()),
    pa.field("input_cached_tokens", pa.int64()),
    pa.field("output_tokens", pa.int64()),
    pa.field("num_model_requests", pa.int64()),
    pa.field("images", pa.int64()),
    pa.field("characters", pa.int64()),
    pa.field("seconds", pa.int64()),
)


def _headers() -> dict[str, str]:
    return {"Authorization": f"Bearer {secrets.get(SECRET)}"}


def _ts(epoch: int) -> lake.datetime:
    return lake.datetime.fromtimestamp(epoch, lake.UTC)


def _buckets(path: str, params: list[tuple[str, str]]) -> list[http.Json]:
    return [b for page in http.pages(f"{API}/{path}", params, _headers()) for b in page["data"]]


def collect_costs() -> int:
    now = lake.now()
    start = (now - COST_WINDOW).replace(hour=0, minute=0, second=0, microsecond=0)
    params = [("start_time", str(int(start.timestamp()))), ("bucket_width", "1d"), ("limit", "31")]
    params += [("group_by", g) for g in ("project_id", "line_item", "api_key_id")]
    buckets = _buckets("costs", params)

    source = "openai_costs"
    if state.digest(buckets) == state.load(source).get("digest"):
        return 0
    landed = lake.land("openai", "costs", buckets, now)
    rows = [
        {
            "bucket_start": _ts(b["start_time"]),
            "bucket_end": _ts(b["end_time"]),
            "organization_id": r.get("organization_id"),
            "project_id": r.get("project_id"),
            "project_name": r.get("project_name"),
            "api_key_id": r.get("api_key_id"),
            "line_item": r.get("line_item"),
            "model": r.get("model"),
            "token_type": r.get("token_type"),
            "quantity": r.get("quantity"),
            "quantity_unit": r.get("quantity_unit"),
            "amount": (r.get("amount") or {}).get("value"),
            "list_amount": (r.get("list_amount") or {}).get("value"),
            "currency": (r.get("amount") or {}).get("currency"),
            "_row_key": state.row_key(
                b["start_time"], r.get("project_id"), r.get("api_key_id"), r.get("line_item"),
                r.get("model"), r.get("token_type"),
            ),
            "_ingested_at": now,
            "_source": landed,
            "raw": json.dumps(r, separators=(",", ":")),
        }
        for b in buckets
        for r in b["results"]
    ]  # fmt: skip
    written = lake.upsert("openai_costs", COSTS_SCHEMA, rows, prune=lake.window("bucket_start", start))
    state.save(source, {"digest": state.digest(buckets), "at": now.isoformat(), "rows": len(rows)})
    return written


def collect_usage() -> int:
    now = lake.now()
    # From UTC midnight: a window starting mid-day would leave the oldest day partial in bronze
    # (and the usage API disagreeing with the daily cost bucket for that day).
    start = (now - USAGE_WINDOW).replace(hour=0, minute=0, second=0, microsecond=0)
    written = 0
    for endpoint, group_by in USAGE_ENDPOINTS.items():
        params = [("start_time", str(int(start.timestamp()))), ("bucket_width", "1h"), ("limit", "168")]
        params += [("group_by", g) for g in group_by]
        buckets = [b for b in _buckets(f"usage/{endpoint}", params) if b["results"]]

        source = f"openai_usage_{endpoint}"
        if state.digest(buckets) == state.load(source).get("digest"):
            continue
        landed = lake.land("openai", f"usage_{endpoint}", buckets, now)
        rows = [
            {
                "bucket_start": _ts(b["start_time"]),
                "bucket_end": _ts(b["end_time"]),
                "endpoint": endpoint,
                "project_id": r.get("project_id"),
                "api_key_id": r.get("api_key_id"),
                "model": r.get("model"),
                "batch": r.get("batch"),
                "service_tier": r.get("service_tier"),
                "input_tokens": r.get("input_tokens"),
                "input_cached_tokens": r.get("input_cached_tokens"),
                "output_tokens": r.get("output_tokens"),
                "num_model_requests": r.get("num_model_requests"),
                "images": r.get("images"),
                "characters": r.get("characters"),
                "seconds": r.get("seconds"),
                "_row_key": state.row_key(
                    endpoint, b["start_time"], r.get("project_id"), r.get("api_key_id"), r.get("model"), r.get("batch")
                ),
                "_ingested_at": now,
                "_source": landed,
                "raw": json.dumps(r, separators=(",", ":")),
            }
            for b in buckets
            for r in b["results"]
        ]
        written += lake.upsert(
            "openai_usage", USAGE_SCHEMA, rows, prune=lake.window("bucket_start", start, endpoint=endpoint)
        )
        state.save(source, {"digest": state.digest(buckets), "at": now.isoformat(), "rows": len(rows)})
    return written
