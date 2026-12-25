"""Month close and restatements: what was reported stays reported; later changes are logged.

    gold.month_close   a month's spend by team env x cost center x channel, frozen once the
                       month has settled (CLOSE_AFTER_DAYS into the next month: CUR, Azure's
                       last-month export and GCP's invoice data are final by then). Never
                       rewritten: it is the number that was reported.
    gold.restatements  every later difference between the current gold figures and the frozen
                       ones (> half a cent and > 0.5%), logged once per new value, with when it
                       was detected. Published as Helias/Billing Restatements (alarmed).

Gold itself always shows the current, best-known figures; month_close and restatements
explain how they moved after reporting.
"""

import os
from datetime import UTC, date, datetime, timedelta
from typing import TYPE_CHECKING, Any, Final

import boto3
import pyarrow as pa
from pyiceberg.exceptions import NoSuchTableError

from helias_collectors import lake

if TYPE_CHECKING:
    from collections.abc import Callable

CATALOG: Final = '"s3tablescatalog/helias-billing"'
CLOSE_AFTER_DAYS: Final = int(os.environ.get("CLOSE_AFTER_DAYS", "10"))
TOLERANCE_USD: Final = 0.005
TOLERANCE_PCT: Final = 0.005
TS = pa.timestamp("us", tz="UTC")
S, D, F, N = pa.string(), pa.date32(), pa.float64(), pa.int64()
KEY: Final = ("team_env", "cost_center", "channel")

CLOSE_SCHEMA: Final = pa.schema([
    pa.field("usage_month", D), pa.field("closed_at", TS), pa.field("team_env", S), pa.field("cost_center", S),
    pa.field("channel", S), pa.field("spend_usd", F), pa.field("list_spend_usd", F), pa.field("line_count", N),
])  # fmt: skip
RESTATE_SCHEMA: Final = pa.schema([
    pa.field("detected_at", TS), pa.field("usage_month", D), pa.field("team_env", S), pa.field("cost_center", S),
    pa.field("channel", S), pa.field("closed_usd", F), pa.field("current_usd", F), pa.field("delta_usd", F),
    pa.field("delta_pct", F),
])  # fmt: skip

type Row = dict[str, Any]


def closes_on(month: date) -> date:
    nxt = month.replace(year=month.year + 1, month=1) if month.month == 12 else month.replace(month=month.month + 1)
    return nxt + timedelta(days=CLOSE_AFTER_DAYS - 1)


def differences(closed: list[Row], current: list[Row], logged: list[Row]) -> list[Row]:
    """Current figures that differ from the frozen ones (and weren't already logged at that value)."""

    def key(r: Row) -> tuple[Any, ...]:
        return (r["usage_month"], *(r[k] or "" for k in KEY))

    frozen = {key(r): float(r["spend_usd"] or 0) for r in closed}
    now = {key(r): float(r["spend_usd"] or 0) for r in current}
    seen = {(key(r), round(float(r["current_usd"]), 6)) for r in logged}
    out: list[Row] = []
    for k in sorted(frozen.keys() | now.keys(), key=str):
        if k[0] not in {c[0] for c in frozen}:
            continue  # month not closed
        a, b = frozen.get(k, 0.0), now.get(k, 0.0)
        delta = b - a
        if abs(delta) <= TOLERANCE_USD or (a and abs(delta) / abs(a) <= TOLERANCE_PCT):
            continue
        if (k, round(b, 6)) in seen:
            continue
        out.append({"usage_month": k[0], **dict(zip(KEY, k[1:], strict=True)), "closed_usd": a, "current_usd": b,
                    "delta_usd": delta, "delta_pct": delta / a if a else None})  # fmt: skip
    return out


def _table(name: str, schema: pa.Schema) -> Any:  # noqa: ANN401 - pyiceberg Table
    cat = lake.catalog()
    try:
        return cat.load_table((lake.GOLD, name))
    except NoSuchTableError:
        return cat.create_table((lake.GOLD, name), schema=schema, properties=lake.TABLE_PROPERTIES)


def _totals(athena: Callable[[str], list[list[str | None]]], months: list[date]) -> list[Row]:
    in_months = ", ".join(f"DATE '{m.isoformat()}'" for m in months)
    rows = athena(f"""
SELECT usage_month, team_env, cost_center, channel, sum(cost_usd), sum(list_cost_usd), sum(line_count)
FROM {CATALOG}.{lake.GOLD}.spend_daily WHERE usage_month IN ({in_months}) GROUP BY 1, 2, 3, 4""")  # noqa: S608 - constants
    return [{"usage_month": date.fromisoformat(r[0] or ""), "team_env": r[1], "cost_center": r[2], "channel": r[3],
             "spend_usd": float(r[4] or 0), "list_spend_usd": float(r[5] or 0), "line_count": int(r[6] or 0)}
            for r in rows[1:]]  # fmt: skip


def run(athena: Callable[[str], list[list[str | None]]], months: list[date], today: date) -> int:
    """Close settled months; log restatements of closed ones among `months`. Returns restatements."""
    now = datetime.now(UTC)
    close = _table("month_close", CLOSE_SCHEMA)
    closed_rows = close.scan().to_arrow().to_pylist()
    closed_months = {r["usage_month"] for r in closed_rows}
    due = sorted(m for m in months if m not in closed_months and today >= closes_on(m))
    if due:
        rows = [r | {"closed_at": now} for r in _totals(athena, due)]
        if rows:
            close.append(pa.Table.from_pylist(rows, schema=CLOSE_SCHEMA))
            closed_rows += rows
            closed_months |= set(due)
    restated: list[Row] = []
    check = sorted(m for m in months if m in closed_months and m not in due)
    if check:
        log = _table("restatements", RESTATE_SCHEMA)
        restated = differences([r for r in closed_rows if r["usage_month"] in check], _totals(athena, check),
                               log.scan().to_arrow().to_pylist())  # fmt: skip
        if restated:
            log.append(pa.Table.from_pylist([r | {"detected_at": now} for r in restated], schema=RESTATE_SCHEMA))
    boto3.client("cloudwatch").put_metric_data(
        Namespace=lake.METRICS_NAMESPACE,
        MetricData=[{"MetricName": "Restatements", "Value": len(restated), "Unit": "Count"}],
    )
    return len(restated)
