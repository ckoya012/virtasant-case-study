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


def test_first_real_days_pair_a_vendors_cost_and_usage() -> None:  # month close re-baselines before them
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


@pytest.mark.parametrize("name", sorted(backfill.LINEAGES))
def test_no_line_runs_on_a_model_before_it_shipped(name: str) -> None:
    gens = backfill.LINEAGES[name]
    assert [g.released for g in gens] == sorted(g.released for g in gens)
    for app in backfill.APPS:
        d = backfill.START
        while d < date(2026, 12, 25):
            gen = backfill.generation(name, app, d)
            assert gen is None or gen.released <= d
            d += backfill.DAY


def test_apps_adopt_a_release_weeks_after_launch_and_keep_the_newest() -> None:
    gpt55 = backfill.LINEAGES["openai-flagship"][-1]
    assert backfill.generation("openai-flagship", "search", gpt55.released) is not gpt55
    assert backfill.generation("openai-flagship", "search", gpt55.released + 45 * backfill.DAY) is gpt55
    assert backfill.generation("openai-flagship", "search", date(2025, 1, 1)).api == "gpt-4o-2024-08-06"
    assert backfill.generation("gemini-flash-lite", "search", date(2025, 1, 1)) is None  # no Lite tier yet


def test_lineage_matches_dated_and_cloud_model_names() -> None:
    assert backfill.lineage("openai", "gpt-5.5-2026-04-23") == "openai-flagship"
    assert backfill.lineage("openai", "gpt-4.1-mini-2025-04-14") == "openai-mini"
    assert backfill.lineage("openai", "gpt-4.1-2025-04-14") is None  # not gpt-4.1-mini
    assert backfill.lineage("aws", "Claude Haiku 4.5") == "bedrock-haiku"
    assert backfill.lineage("aws", "Nova Lite") is None  # shipped before the window: never renamed
    assert (
        backfill.lineage("gcp", backfill.GcpExport().model({"sku_description": "Gemini 3.8 Flash Input Text Tokens"}))
        == "gemini-flash"
    )


def test_older_generations_bill_at_their_own_prices() -> None:
    gpt4o, *_, gpt55 = backfill.LINEAGES["openai-flagship"]
    assert backfill.price_ratio(gpt4o, gpt55, "input") == pytest.approx(2.5 / 5)
    assert backfill.price_ratio(gpt4o, gpt55, "output") == pytest.approx(10 / 30)
    assert backfill.price_ratio(gpt4o, gpt55, "cached") == pytest.approx(1.25 / 0.5)


def test_renames_reach_every_column_that_names_the_model() -> None:
    old, new = backfill.LINEAGES["azure-mini"][0], backfill.LINEAGES["azure-mini"][-1]
    r = {"Tags": '{"app-id":"app3102","deployment":"gpt-4.1-mini"}', "x_SkuDetails": '{"model":"gpt-4.1-mini"}',
         "x_SkuMeterName": "gpt 4.1 mini Outp glbl Tokens", "SkuPriceId": "DZH318Z0HHG7_1L47_1K Tokens",
         "ListUnitPrice": Decimal("0.0016")}  # fmt: skip
    backfill.Focus().rename(r, new, old, 0.375, {"ListUnitPrice": pa.decimal128(38, 18)})
    assert '"deployment":"gpt-4o-mini"' in r["Tags"]
    assert r["x_SkuMeterName"] == "gpt 4o mini Outp glbl Tokens"
    assert '"gpt-4o-mini"' in r["x_SkuDetails"]
    assert r["SkuPriceId"].endswith("_1L47_1K Tokens")
    assert r["ListUnitPrice"] == Decimal("0.0006")

    haiku35, haiku45 = backfill.LINEAGES["bedrock-haiku"]
    cur = {"product": [("product_name", "Claude Haiku 4.5 (Amazon Bedrock Edition)"), ("model", "Claude Haiku 4.5")],
           "line_item_product_code": "7g37zhparap7eesm9k78jrzqc",
           "line_item_unblended_rate": "1.1000000000"}  # fmt: skip
    backfill.Cur().rename(cur, haiku45, haiku35, 0.8 / 1.1, {})
    assert dict(cur["product"])["model"] == "Claude 3.5 Haiku"
    assert dict(cur["product"])["product_name"] == "Claude 3.5 Haiku (Amazon Bedrock Edition)"
    assert cur["line_item_product_code"] != "7g37zhparap7eesm9k78jrzqc"
    assert float(cur["line_item_unblended_rate"]) == pytest.approx(0.8)

    line = {"model": "gpt-5.5-2026-04-23", "line_item": "gpt-5.5-2026-04-23, output"}
    gpt5 = backfill.LINEAGES["openai-flagship"][2]
    backfill.OpenAICosts().rename(line, backfill.LINEAGES["openai-flagship"][-1], gpt5, 1, {})
    assert line == {"model": "gpt-5-2025-08-07", "line_item": "gpt-5-2025-08-07, output"}


def test_every_generation_is_in_the_model_catalog() -> None:
    """A renamed line must map to a canonical model, or the unmapped_models check fails."""
    import re  # noqa: PLC0415
    from pathlib import Path  # noqa: PLC0415

    text = (Path(__file__).parents[3] / "registry/models.yaml").read_text()
    known = set(re.findall(r"model: ([\w.-]+)", text))
    known |= {a.strip() for group in re.findall(r"aliases: \[([^\]]*)\]", text) for a in group.split(",")}
    for gens in backfill.LINEAGES.values():
        for g in gens:
            name = g.api or g.label
            key = re.sub(r"-([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{8})$", "", re.sub(r"[ _]+", "-", name)).lower()
            assert key in known, name


def test_budget_periods_are_a_mid_year_reforecast_then_the_registry() -> None:
    assert backfill._budget_period("2025-03") == date(2025, 1, 1)
    assert backfill._budget_period("2025-07") == date(2025, 7, 1)
    assert backfill._budget_period("2026-11") == date(2026, 1, 1)
    assert backfill.budget_for([100, 400, 200]) == 250  # the median month plus 20%, to $50
    assert backfill.budget_for([]) == 50


NOW = backfill.ANCHOR + 5 * backfill.DAY  # five days after the history was generated


@pytest.mark.parametrize(
    ("last", "start"),
    [
        (date(2026, 12, 17), date(2026, 12, 18)),  # the gap after the old cut-over is filled
        (NOW, NOW - backfill.DAY),  # an hour later: yesterday is finished, today rewritten
        (NOW - backfill.DAY, NOW - backfill.DAY),  # just after midnight: yesterday completed
        (None, backfill.ANCHOR),  # no mock lines yet: from the anchor, not two years back
    ],
)
def test_roll_rewrites_from_the_gap_or_yesterday(last: date | None, start: date) -> None:
    assert backfill.roll_start(last, NOW) == start


def test_today_grows_through_the_day_and_a_day_is_the_same_whenever_generated() -> None:
    from datetime import UTC, datetime  # noqa: PLC0415

    src = backfill.OpenAICosts()
    line = {"bucket_start": None, "bucket_end": None, "project_id": "proj", "api_key_id": "k",
            "model": "text-embedding-3-small", "token_type": "input", "quantity": 100.0, "amount": 1.0,
            "list_amount": 1.0}  # fmt: skip
    schema = pa.schema([("bucket_start", pa.timestamp("us", tz="UTC")), ("bucket_end", pa.timestamp("us", tz="UTC")),
                        ("project_id", pa.string()), ("api_key_id", pa.string()), ("model", pa.string()),
                        ("token_type", pa.string()), ("quantity", pa.float64()), ("amount", pa.float64()),
                        ("list_amount", pa.float64()), ("_row_key", pa.string()), ("_ingested_at", pa.timestamp("us")),
                        ("_source", pa.string())])  # fmt: skip
    ctx = {"now": None, "app_of": {id(line): "search"}, "share": {("search", "openai"): 1.0}}
    six_am = datetime(NOW.year, NOW.month, NOW.day, 6, tzinfo=UTC)
    assert backfill.day_passed(six_am) == 0.25

    def day(partial: dict[date, float] | None = None) -> dict:
        [row] = backfill.generate(src, [(line, 1.0)], schema, ctx, start=NOW, until=NOW + backfill.DAY, partial=partial)
        return row

    full, quarter = day(), day({NOW: 0.25})
    assert quarter["quantity"] == pytest.approx(full["quantity"] * 0.25)
    assert quarter["amount"] == pytest.approx(full["amount"] * 0.25)
    assert quarter["_row_key"] == full["_row_key"]  # the same line, rewritten as the day goes on
    # Generated alone or as part of a longer run, a day comes out the same (ANCHOR, not the clock).
    week = backfill.generate(src, [(line, 1.0)], schema, ctx, start=NOW - 6 * backfill.DAY, until=NOW + backfill.DAY)
    assert week[-1]["quantity"] == full["quantity"]
