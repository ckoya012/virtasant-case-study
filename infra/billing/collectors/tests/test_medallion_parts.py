"""Change detection, contracts and month arithmetic."""

from datetime import date

import pyarrow as pa
import pytest
from helias_collectors import changes, closing, contracts, medallion
from helias_collectors.sources import BY_TABLE, SILVER_SOURCES


def test_month_partition_values() -> None:
    assert changes.month_of(0, "month") == date(1970, 1, 1)
    assert changes.month_of(683, "month") == date(2026, 12, 1)  # (2026 - 1970) * 12 + 11
    assert changes.month_of("2026-11", "identity") == date(2026, 11, 1)
    assert changes.month_of(None, "month") is None


def test_month_range_and_next_month() -> None:
    assert medallion.month_range(date(2026, 11, 15), date(2027, 1, 2)) == [
        date(2026, 11, 1), date(2026, 12, 1), date(2027, 1, 1),
    ]  # fmt: skip
    assert medallion._next_month(date(2026, 12, 1)) == date(2027, 1, 1)


def test_conform_casts_and_rejects_drift() -> None:
    schema = contracts.GOLD["reconciliation_daily"]
    cols = [f.name for f in schema if f.name != "_processed_at"]
    data = pa.table({c: pa.array([None], pa.string()) for c in cols})
    out = contracts.conform(data, schema, "reconciliation_daily")
    assert out.schema.field("usage_date").type == pa.date32()
    with pytest.raises(contracts.ContractError, match="lacks"):
        contracts.conform(data.drop_columns(["status"]), schema, "reconciliation_daily")
    with pytest.raises(contracts.ContractError, match="outside"):
        contracts.conform(data.append_column("surprise", pa.array([1])), schema, "reconciliation_daily")


def test_every_silver_source_has_its_sql_and_a_known_target() -> None:
    for src in SILVER_SOURCES:
        stem, target = src.silver  # ty: ignore[not-iterable]
        assert target in contracts.SILVER
        sql = medallion.silver_sql(stem, [date(2026, 12, 1)])
        assert "__" not in sql.replace("__BRONZE__", ""), f"{stem}: unfilled placeholder"
    assert BY_TABLE["aws_cur"].partition == ("identity", "billing_period")


def test_restatements_only_for_closed_months_and_once_per_value() -> None:
    aug, sep = date(2026, 8, 1), date(2026, 9, 1)
    closed = [
        {"usage_month": aug, "team_env": "a--prod", "cost_center": "cc-1", "channel": "openai", "spend_usd": 100.0}
    ]
    current = [
        {"usage_month": aug, "team_env": "a--prod", "cost_center": "cc-1", "channel": "openai", "spend_usd": 103.0},
        {"usage_month": sep, "team_env": "a--prod", "cost_center": "cc-1", "channel": "openai", "spend_usd": 50.0},
    ]
    diffs = closing.differences(closed, current, [])
    assert [(d["usage_month"], d["delta_usd"]) for d in diffs] == [(aug, 3.0)]  # September isn't closed
    logged = [
        {"usage_month": aug, "team_env": "a--prod", "cost_center": "cc-1", "channel": "openai", "current_usd": 103.0}
    ]
    assert closing.differences(closed, current, logged) == []  # same value isn't logged twice
    small = [current[0] | {"spend_usd": 100.004}]
    assert closing.differences(closed, small, []) == []  # within tolerance
    assert closing.closes_on(date(2026, 12, 1)) == date(2027, 1, 10)
