"""Change detection, contracts and month arithmetic."""

import re
from datetime import date
from importlib import resources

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


def _token_type(name: str) -> str:
    return next((kind for pattern, kind in medallion.TOKEN_TYPE_RULES if re.search(pattern, name)), "other")


@pytest.mark.parametrize(
    ("name", "kind"),
    [
        # OpenAI token types
        ("input", "input"), ("total", "input"), ("output", "output"),
        ("input_cached", "cached_input"), ("input_cache_write_30m", "cache_write"),
        # AWS usage types
        ("USE1-MP:USE1_InputTokenCount-Units", "input"),
        ("USE1-NovaMicro-output-tokens", "output"),
        ("USE1-MP:USE1_CacheReadInputTokenCount-Units", "cached_input"),
        ("USE1-MP:USE1_CacheWrite1hInputTokenCount-Units", "cache_write"),
        # Azure meters
        ("gpt 4.1 mini Inp glbl Tokens", "input"),
        ("gpt 4.1 mini Outp glbl Tokens", "output"),
        ("gpt-4.1-mini-dev-ft opt glbl Tokens", "output"),
        ("gpt-4o-mini-transcribe-txt-out-dz Tokens", "output"),
        ("computer-use-inpt-glbl Tokens", "input"),
        ("gpt img 1.5 in img DZ 1M Tokens", "input"),
        ("5.1 codex cd inp Gl 1M Tokens", "cached_input"),
        ("gpt-4o-rt-txt-1217 cchd Inp glbl Tokens", "cached_input"),
        ("5.6 luna LongCo Cd Wr Std Gl 1M Tokens", "cache_write"),
        ("56luna LoCo CdWr12h Gl 1M Tokens", "cache_write"),
        ("gpt-4.1 FT Training global Tokens", "other"),
        ("text-embedding-3-small-glbl Tokens", "input"),
        # Google SKUs
        ("Generate content input token count gemini 3.8 flash text", "input"),
        ("Gemini 3.8 Flash Global Text Input - Predictions", "input"),
        ("Gemini 3.8 Flash Global Text Output - Predictions", "output"),
        ("Gemini 3.8 Flash Global Text Input Caching", "cached_input"),
        ("Gemini 3.8 Flash Text Input Caching Storage", "other"),
    ],
)  # fmt: skip
def test_token_type_reads_each_providers_billing_names(name: str, kind: str) -> None:
    assert _token_type(name) == kind


def test_google_skus_count_tokens_even_when_the_name_does_not_say_so() -> None:
    sql = resources.files("helias_collectors").joinpath("sql/silver/cost_gcp.sql").read_text()
    storage, counted = re.findall(r"regexp_like\(sku_description, '([^']+)'\)", sql)

    def counts(sku: str) -> bool:
        return not re.search(storage, sku) and bool(re.search(counted, sku))

    assert counts("Gemini 3.8 Flash Global Text Input - Predictions")
    assert counts("Gemini 3.8 Flash Global Text Output - Predictions")
    assert counts("Gemini 3.8 Flash Global Text Input Caching")
    assert counts("Generate content output token count gemini 3.8 flash text")
    assert not counts("Gemini 3.8 Flash Text Input Caching Storage")
    assert not counts("Imagen 4 Image Generation")
