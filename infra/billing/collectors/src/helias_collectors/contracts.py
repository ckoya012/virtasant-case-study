"""Table contracts for silver and gold: exact columns, types and partitioning.

Every write casts the query result to its contract and fails on a missing or unexpected
column, so the SQL and its table can only change together (a silently widened or
re-typed column can't reach readers). Fact tables are partitioned by usage_month, the
unit of incremental rebuild.
"""

from typing import Final

import pyarrow as pa

S, D, F, B, N = pa.string(), pa.date32(), pa.float64(), pa.bool_(), pa.int64()
TS: Final = pa.timestamp("us", tz="UTC")


class ContractError(ValueError):
    pass


def _schema(*cols: tuple[str, pa.DataType]) -> pa.Schema:
    return pa.schema([pa.field(n, t) for n, t in cols] + [pa.field("_processed_at", TS)])


# Attribution and model columns shared by silver lines.
_ATTRIBUTED = (
    ("provider", S), ("platform", S), ("scope_id", S), ("key_id", S), ("resource_id", S),
    ("team_env", S), ("team", S), ("department", S), ("sub_department", S), ("cost_center", S), ("env", S),
    ("app_id", S), ("app_short_name", S), ("key_name", S), ("key_retired", B),
    ("model_raw", S), ("model", S), ("model_vendor", S), ("model_family", S), ("model_mapped", B),
    ("attribution", S),
)  # fmt: skip
_LINEAGE = (("bronze_table", S), ("bronze_row_key", S), ("bronze_source", S))

SILVER: Final = {
    "cost_line": _schema(
        ("line_id", S), ("usage_date", D), ("usage_month", D), ("invoice_month", D), *_ATTRIBUTED,
        ("charge_type", S), ("token_type_raw", S), ("token_type", S),
        ("usage_quantity", F), ("usage_unit", S), ("tokens", F),
        ("cost", F), ("list_cost", F), ("currency", S), ("units_per_usd", F), ("fx_rate_date", D),
        ("cost_usd", F), ("list_cost_usd", F), *_LINEAGE,
    ),
    "usage_line": _schema(
        ("line_id", S), ("usage_date", D), ("usage_month", D), *_ATTRIBUTED,
        ("input_tokens", F), ("cached_input_tokens", F), ("cache_write_tokens", F), ("output_tokens", F),
        ("requests", F), *_LINEAGE,
    ),
    "fx_daily": _schema(
        ("currency", S), ("rate_date", D), ("units_per_usd", F), ("published_date", D), ("carried_forward", B),
    ),
}  # fmt: skip

_ORG = (("team_env", S), ("team", S), ("department", S), ("sub_department", S), ("cost_center", S), ("env", S))
_CURRENT = (("current_team_env", S), ("current_department", S), ("current_cost_center", S))
_MODEL = (("model", S), ("model_vendor", S), ("model_family", S))

GOLD: Final = {
    "spend_daily": _schema(
        ("grain_key", S), ("usage_date", D), ("usage_month", D), ("channel", S), ("platform", S), ("channel_type", S),
        *_ORG, *_CURRENT, ("app_id", S), ("app_short_name", S), *_MODEL, ("token_type", S), ("attribution", S),
        ("key_retired", B), ("cost_usd", F), ("list_cost_usd", F), ("discount_usd", F), ("cost_unconverted", F),
        ("tokens", F), ("line_count", N),
    ),
    "usage_daily": _schema(
        ("grain_key", S), ("usage_date", D), ("usage_month", D), ("channel", S), ("platform", S), ("channel_type", S),
        *_ORG, *_CURRENT, ("app_id", S), ("app_short_name", S), *_MODEL, ("attribution", S), ("key_retired", B),
        ("input_tokens", F), ("cached_input_tokens", F), ("cache_write_tokens", F), ("output_tokens", F),
        ("total_tokens", F), ("requests", F),
    ),
    "model_unit_cost_daily": _schema(
        ("grain_key", S), ("usage_date", D), ("usage_month", D), ("channel", S), ("channel_type", S), *_MODEL,
        ("cost_usd", F), ("list_cost_usd", F), ("billed_tokens", F), ("usage_tokens", F), ("tokens", F),
        ("requests", F), ("usd_per_mtok", F), ("list_usd_per_mtok", F), ("input_usd_per_mtok", F),
        ("output_usd_per_mtok", F), ("usd_per_request", F),
    ),
    "budget_monthly": _schema(
        ("grain_key", S), ("usage_month", D), *_ORG, ("budget_usd", F), ("spend_usd", F), ("list_spend_usd", F),
        ("days_in_month", N), ("days_elapsed", N), ("forecast_usd", F), ("spend_pct_of_budget", F),
    ),
    "spend_monthly": _schema(
        ("grain_key", S), ("usage_month", D), ("channel", S), ("channel_type", S), *_ORG,
        ("app_id", S), ("app_short_name", S), *_MODEL, ("status", S),
        ("spend_usd", F), ("list_spend_usd", F), ("tokens", F),
        ("prev_spend_usd", F), ("prev_list_spend_usd", F), ("prev_tokens", F),
        ("volume_usd", F), ("price_usd", F), ("new_usd", F), ("stopped_usd", F), ("other_usd", F),
    ),
    "reconciliation_daily": _schema(
        ("grain_key", S), ("usage_date", D), ("usage_month", D), ("channel", S), ("team_env", S), ("model", S),
        ("metric", S), ("usage_api_value", F), ("billing_value", F), ("delta", F), ("delta_pct", F),
        ("cost_usd", F), ("status", S),
    ),
}  # fmt: skip

# Tables partitioned by usage_month (the rest are small and rewritten whole).
MONTHLY: Final = {"cost_line", "usage_line", *GOLD}

DQ_RESULTS: Final = pa.schema([
    pa.field("run_id", S), pa.field("run_at", TS), pa.field("check_name", S), pa.field("scope", S),
    pa.field("status", S), pa.field("observed", F), pa.field("expected", F), pa.field("detail", S),
])  # fmt: skip
PIPELINE_HEALTH: Final = pa.schema([
    pa.field("source", S), pa.field("kind", S), pa.field("last_commit_at", TS), pa.field("age_hours", F),
    pa.field("sla_hours", F), pa.field("status", S), pa.field("checked_at", TS),
])  # fmt: skip


def conform(data: pa.Table, schema: pa.Schema, table: str) -> pa.Table:
    """The query result cast to its contract: same columns, contract order and types."""
    have = set(data.column_names)
    want = [f.name for f in schema if f.name != "_processed_at"]
    if missing := [c for c in want if c not in have]:
        raise ContractError(f"{table}: query lacks contract columns {missing}")
    if extra := sorted(have - set(want) - {"_processed_at"}):
        raise ContractError(f"{table}: query has columns outside the contract {extra}")
    cols = [data.column(c).cast(schema.field(c).type, safe=False) for c in want]
    return pa.Table.from_arrays(cols, schema=pa.schema([schema.field(c) for c in want]))
