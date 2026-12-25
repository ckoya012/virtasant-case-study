"""The backfill generator's rules: the retail calendar, launches and pauses, model choice, scaling."""

from datetime import date
from decimal import Decimal

import pyarrow as pa
import pytest
from helias_collectors import backfill, lake


@pytest.mark.parametrize(("year", "day"), [(2025, date(2025, 11, 28)), (2026, date(2026, 11, 27))])
def test_black_friday_is_the_day_after_the_fourth_thursday(year: int, day: date) -> None:
    assert backfill.black_friday(year) == day


ORDINARY = date(2026, 5, 13)  # a Wednesday in May: no event touches it


@pytest.mark.parametrize(
    ("app", "day", "ago", "low", "high"),
    [
        ("search", date(2026, 11, 27), 28, 2.5, 3.0),  # Black Friday
        ("care-bot", date(2026, 12, 10), 15, 1.4, 1.6),  # the run to Christmas
        ("returns-ai", date(2026, 1, 12), 347, 2.4, 2.6),  # the January returns wave
        ("trend-radar", date(2026, 9, 20), 96, 2.1, 2.3),  # fashion week
        ("invoice-ai", date(2026, 3, 31), 269, 3.4, 3.6),  # quarter close
        ("llm-gateway", date(2026, 2, 20), 308, 3.0, 3.2),  # runaway loop, inside the February freeze
        ("search", date(2026, 2, 18), 310, 0.7, 0.8),  # the February budget freeze
        ("copywriter", date(2026, 8, 12), 135, 0.75, 0.85),  # the August lull
        ("search", ORDINARY, 226, 1.0, 1.0),
    ],
)
def test_demand_follows_the_retail_calendar(app: str, day: date, ago: int, low: float, high: float) -> None:
    assert low <= demand_at(app, day, ago) <= high


def demand_at(app: str, day: date, ago: int) -> float:
    return backfill.demand(app, day, ago)


def test_launches_ramp_in_and_pauses_switch_off() -> None:
    start = backfill.APPS["invoice-ai"]["start"]
    assert backfill.active("invoice-ai", start + 1) == 0
    assert backfill.active("invoice-ai", start) == pytest.approx(1 / 30)
    assert backfill.active("invoice-ai", start - 60) == 1
    paused_from, paused_to = backfill.APPS["store-assist"]["pause"]
    assert backfill.active("store-assist", paused_from) == 0
    assert backfill.active("store-assist", paused_to) == 1
    assert backfill.active("search", 700) == 1  # no launch date: there from the start


def test_apps_run_on_their_own_models() -> None:
    assert backfill.runs_on("search", "openai", "gpt-4.1-mini-2025-04-14")
    assert not backfill.runs_on("search", "openai", "gpt-6-luna")  # the dummy traffic calls it; no app does
    assert not backfill.runs_on("search", "openai", "gpt-4.1-2025-04-14")  # not gpt-4.1-mini
    assert backfill.runs_on("copywriter", "openai", "gpt-4o-2024-08-06")
    assert not backfill.runs_on("copywriter", "openai", "gpt-4o-mini-2024-07-18")
    assert backfill.runs_on("care-bot", "aws", "Claude Haiku 4.5")  # cloud channels keep every model


def test_noise_is_shared_by_a_vendors_cost_and_usage_lines() -> None:
    a = backfill.noise(ORDINARY, "search", "openai")
    assert a == backfill.noise(ORDINARY, "search", "openai")
    assert 0.85 <= a <= 1.15
    assert a != backfill.noise(ORDINARY, "care-bot", "openai")


def test_templates_average_per_day_and_bill_openai_at_list() -> None:
    src = backfill.OpenAICosts()
    rows = [
        {"bucket_start": d, "project_id": "proj", "api_key_id": "k", "model": "gpt-4.1-mini", "token_type": "input",
         "quantity": q, "amount": 0.0, "list_amount": cost}
        for d, q, cost in ((date(2026, 12, 1), 100.0, 1.0), (date(2026, 12, 2), 300.0, 3.0))
    ]  # fmt: skip
    [(line, usd)] = backfill.templates(src, rows, {date(2026, 12, 1), date(2026, 12, 2)})
    assert line["quantity"] == 200  # the average day
    assert line["amount"] == line["list_amount"] == 2  # complimentary tokens are paid in the backfill
    assert usd == 2


def test_scaling_keeps_each_columns_type() -> None:
    assert backfill._scale(10.0, 1.5, pa.int64()) == 15
    assert isinstance(backfill._scale("0.5", 2, pa.decimal128(38, 18)), Decimal)
    assert backfill._scale(None, 2, pa.float64()) is None


def test_backfill_stops_before_each_vendors_first_real_day() -> None:
    from datetime import datetime  # noqa: PLC0415

    def at(d: str) -> datetime:
        return datetime.fromisoformat(f"{d}T00:00:00+00:00")

    raw = {s.table: [] for s in backfill.SOURCES}
    raw["openai_costs"] = [{"bucket_start": at("2026-12-18")}]
    raw["openai_usage"] = [{"bucket_start": at("2026-12-17")}]  # usage began a day earlier
    raw["anthropic_cost"] = [{"bucket_start": at("2026-12-24")}]
    raw["aws_cur"] = [
        {"line_item_usage_start_date": at("2026-12-24"), "line_item_product_code": "AmazonBedrock",
         "line_item_line_item_type": "Usage", "product": []},
        {"line_item_usage_start_date": at("2026-12-01"), "line_item_product_code": "AWSBudgets",
         "line_item_line_item_type": "Usage", "product": []},  # not Bedrock: not a template, not a cutoff
    ]  # fmt: skip
    until = backfill._first_real_days(raw)
    assert until["openai_costs"] == until["openai_usage"] == date(2026, 12, 17)  # a vendor's pair shares one
    assert until["anthropic_cost"] == until["anthropic_usage"] == date(2026, 12, 24)
    assert until["aws_cur"] == date(2026, 12, 24)
    assert until["gcp_billing"] == until["azure_costs"] == date(2026, 12, 17)  # no real rows: the earliest


def test_provider_deliveries_never_match_backfilled_rows() -> None:
    from pyiceberg.expressions import EqualTo  # noqa: PLC0415
    from pyiceberg.expressions.visitors import expression_evaluator  # noqa: PLC0415
    from pyiceberg.schema import Schema  # noqa: PLC0415
    from pyiceberg.typedef import Record  # noqa: PLC0415
    from pyiceberg.types import NestedField, StringType  # noqa: PLC0415

    schema = Schema(NestedField(1, "billing_period", StringType()), NestedField(2, "_source", StringType()))
    matches = expression_evaluator(schema, lake.delivered(EqualTo("billing_period", "2026-12")), case_sensitive=True)
    assert matches(Record("2026-12", "cur/2026-12/manifest.json"))  # the provider's own row: replaced
    assert not matches(Record("2026-12", f"{lake.BACKFILL_PREFIX}aws_cur/month=2026-12.json.gz"))  # history: kept
    assert not matches(Record("2026-11", "cur/2026-11/manifest.json"))  # another period: kept
