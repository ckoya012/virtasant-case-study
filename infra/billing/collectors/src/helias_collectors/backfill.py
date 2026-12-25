"""Backfill the live lake with two years of mock provider history, before the real data began.

    HISTORY_START=2025-01-01 python -m helias_collectors.backfill            # write, then refresh
    HISTORY_START=2025-01-01 python -m helias_collectors.backfill --reset    # remove the backfill
    HISTORY_START=2025-01-01 python -m helias_collectors.backfill --restate 2025-10

Writes raw rows into bronze in each provider's own shape (OpenAI costs and usage, Claude cost and
usage reports, AWS CUR 2.0, Azure FOCUS, the GCP billing export) for every day from 2025-01-01 up
to the day before each vendor's first real line, plus the real Bank of Canada FX history the
collector hasn't fetched, and dated budgets for the mock years. Then the real medallion refresh
builds silver and gold from mock history and real data together: one dataset.

Safe by construction. Every backfilled row's _source starts with backfill/ (lake.BACKFILL_PREFIX):
a re-run deletes and rewrites only those rows, provider deliveries never replace or prune them
(lake.upsert, lake.replace_period), and the dashboard reads the cut-over date from it. Real rows
are only read, as templates; the registry's real budgets (also the spend caps) are untouched and
apply again from today.

How the rows are made. The real lake's genuine provider lines (the hourly dummy traffic) are the
templates, so every column is what the provider sends and the silver SQL and attribution rules
apply unchanged. Each template line is repeated for every day, quantities and costs scaled
together (unit prices stay true) by:

    the app's target spend   today's level, per app (APPS), split across its channels
    its trend                annual growth, backwards from today; launches ramp in over 30 days
    the retail calendar      Black Friday / Cyber week, the January returns wave, fashion weeks,
                             month and quarter close, the February freeze, the August lull
    one-off events           a runaway retry loop in llm-gateway; prompt caching rolled out in
                             the gateway's Claude traffic; copywriter moving gpt-4o -> gpt-4.1-mini;
                             store-assist paused for six weeks; care-bot's answers lengthening;
                             Google cutting Gemini 3.8 Flash by 40%; two days where OpenAI's
                             billing disagrees with its usage API by 7% (for reconciliation)

The GCP export has no real rows yet, so its lines are built from the collector's own schema.
Noise is seeded per day, app and platform, so a usage line and its cost line move together.
"""

import gzip
import hashlib
import json
import logging
import random
import time
from collections import defaultdict
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Final

import boto3
import pyarrow as pa
from pyiceberg.exceptions import NoSuchTableError
from pyiceberg.expressions import And, EqualTo, StartsWith

from helias_collectors import fx, gcp_billing, lake, lock, medallion, monitor
from helias_collectors.sources import BY_TABLE

if TYPE_CHECKING:
    from collections.abc import Iterable

log = logging.getLogger(__name__)

BACKFILL: Final = lake.BACKFILL_PREFIX
START: Final = date(2025, 1, 1)
CAD_PER_USD: Final = 1.38  # only to size spend before the pipeline converts at real daily rates

type Row = dict[str, Any]

# Today's spend per app in USD a day, how fast it grew, and when it launched (days before today).
APPS: Final[dict[str, dict[str, Any]]] = {
    "llm-gateway": {"usd": 70, "growth": 0.7},
    "search": {"usd": 50, "growth": 0.7},
    "fit-advisor": {"usd": 35, "growth": 0.5, "start": 450},
    "care-bot": {"usd": 55, "growth": 0.35},
    "trend-radar": {"usd": 22, "growth": 1.6, "start": 400},
    "sketch-gen": {"usd": 12, "growth": 0.35, "start": 600},
    "demand-ai": {"usd": 20, "growth": 0.7, "start": 540},
    "returns-ai": {"usd": 10, "growth": 0.35, "start": 670},
    "store-assist": {"usd": 8, "growth": 0.85, "start": 425, "pause": (240, 198)},
    "copywriter": {"usd": 22, "growth": 0.85},
    "invoice-ai": {"usd": 6, "growth": 0.35, "start": 300},
    "": {"usd": 3, "growth": 0.5},  # lines known only to a team env (team-scope)
}
RETAIL: Final = {"search", "fit-advisor", "care-bot", "store-assist"}
# How an app's spend splits across the channels it uses (the dummy traffic calls every channel
# equally, so its own mix says nothing about where a retailer's money goes).
CHANNEL_WEIGHT: Final = {"openai": 1.0, "anthropic": 1.0, "aws": 1.0, "azure": 0.7, "gcp": 0.8}
# The models an app really runs on a direct vendor. The dummy traffic calls every model on every
# key, which no real app does (and which would multiply every table by the model count).
MODELS: Final[dict[str, tuple[str, ...]]] = {
    "openai": ("gpt-4.1-mini", "gpt-5.5"),
    "anthropic": ("claude-haiku-5-5", "claude-sonnet-5-6"),
}
APP_MODELS: Final[dict[tuple[str, str], tuple[str, ...]]] = {
    ("copywriter", "openai"): ("gpt-4o", "gpt-4.1-mini"),  # the migration story needs both
}


def runs_on(app: str, platform: str, raw_model: str) -> bool:
    """Whether a template line's model is one this app uses (cloud channels keep every model)."""
    wanted = APP_MODELS.get((app, platform)) or MODELS.get(platform)
    if wanted is None:
        return True
    return any(raw_model == m or raw_model.startswith(f"{m}-2") for m in wanted)  # "-2": a dated version


DAY: Final = timedelta(days=1)


# --- the calendar -------------------------------------------------------------------


def black_friday(year: int) -> date:
    """The day after the fourth Thursday of November."""
    first = date(year, 11, 1)
    thursday = 1 + (3 - first.weekday()) % 7
    return date(year, 11, thursday + 22)


def demand(app: str, d: date, ago: int) -> float:
    """How busy an app is on a day relative to its trend. 1 = an ordinary day."""
    y, mo, day = d.year, d.month, d.day
    f = 1.0
    if mo == 2 and day >= 10:
        f *= 0.78  # post-holiday budget freeze
    if mo == 8:
        f *= 0.8  # August lull
    bf = black_friday(y)
    cyber = bf + 3 * DAY
    if app in RETAIL:
        if bf - 2 * DAY <= d <= cyber + DAY:
            f *= 2.2 if app == "care-bot" else 2.8
        elif cyber + 2 * DAY <= d <= date(y, 12, 24):
            f *= 1.5 if app == "care-bot" else 1.3
        if app != "care-bot" and date(y, 6, 20) <= d <= date(y, 7, 15):
            f *= 1.45  # summer sale
    if mo == 1 and day >= 2:
        f *= {"returns-ai": 2.5, "care-bot": 1.5}.get(app, 1.0)  # the January returns wave
    if app in ("trend-radar", "sketch-gen"):
        if date(y, 2, 8) <= d <= date(y, 3, 8) or date(y, 9, 5) <= d <= date(y, 10, 5):
            f *= 2.2  # fashion weeks
        if mo == 12:
            f *= 0.55
    if app == "copywriter":
        if date(y, 11, 1) <= d <= bf - 3 * DAY:
            f *= 1.9  # Black Friday campaign copy
        if mo == 3:
            f *= 1.5  # spring collection launch
    if app == "invoice-ai":
        last = (date(y + (mo == 12), mo % 12 + 1, 1) - DAY).day
        if day >= last - 2 or day <= 2:
            f *= 3.5 if mo % 3 == 0 and day >= last - 2 else 2.5  # month and quarter close
    if app == "demand-ai" and mo % 3 == 1 and day <= 14:
        f *= 1.8  # quarterly planning
    if app == "llm-gateway" and 301 < ago <= 310:
        f *= 4.0  # a runaway retry loop, fixed after nine days
    return f


def active(app: str, ago: int) -> float:
    """0 before launch or while paused, ramping to 1 over the first 30 days."""
    cfg = APPS.get(app, APPS[""])
    if (p := cfg.get("pause")) and p[1] < ago <= p[0]:
        return 0.0
    start = cfg.get("start")
    if start is None:
        return 1.0
    return 0.0 if ago > start else min(1.0, (start - ago + 1) / 30)


def noise(*parts: object) -> float:
    """Seeded day-to-day noise, shared by every line of the same day, app and platform, so a
    vendor's usage line and its cost line move together and still reconcile."""
    seed = int(hashlib.sha256("|".join(map(str, parts)).encode()).hexdigest()[:12], 16)
    return 0.85 + random.Random(seed).random() * 0.3  # noqa: S311 - mock data, not security


# --- templates ----------------------------------------------------------------------


class Source:
    """How one raw table is turned into template lines and then into days."""

    table: str
    time_cols: tuple[str, ...] = ()
    qty_cols: tuple[str, ...] = ()
    cost_cols: tuple[str, ...] = ()
    platform: str = ""

    def keep(self, r: Row) -> bool:
        return True

    def identity(self, r: Row, skip: set[str]) -> tuple:
        return tuple((k, _hashable(v)) for k, v in sorted(r.items()) if k not in skip)

    def scope(self, r: Row) -> str | None:
        raise NotImplementedError

    def app(self, r: Row, keys: dict[str, str], resources: dict[str, str]) -> str | None:
        raise NotImplementedError

    def model(self, r: Row) -> str:
        return str(r.get("model") or "")

    def output(self, r: Row) -> bool:
        return False

    def usd(self, r: Row) -> float:
        return sum(_num(r.get(c)) for c in self.cost_cols[:1])

    def stamp(self, r: Row, d: date) -> None:
        raise NotImplementedError


def _num(v: Any) -> float:  # noqa: ANN401 - provider values: str, Decimal, int, float
    if v is None or v == "":
        return 0.0
    return float(v)


def _hashable(v: Any) -> Any:  # noqa: ANN401 - any provider value
    if isinstance(v, list):
        return tuple(tuple(x) if isinstance(x, list | tuple) else x for x in v)
    if isinstance(v, dict):
        return tuple(sorted(v.items()))
    return v


def _ts(d: date) -> datetime:
    return datetime(d.year, d.month, d.day, tzinfo=UTC)


def _naive(d: date) -> datetime:
    return datetime(d.year, d.month, d.day)  # CUR and FOCUS store naive UTC timestamps


def _month(d: date) -> date:
    return d.replace(day=1)


def _next_month(d: date) -> date:
    return (d.replace(day=28) + timedelta(days=4)).replace(day=1)


class OpenAICosts(Source):
    table, platform = "openai_costs", "openai"
    time_cols = ("bucket_start", "bucket_end")
    qty_cols, cost_cols = ("quantity",), ("amount", "list_amount")

    def scope(self, r: Row) -> str | None:
        return r["project_id"]

    def app(self, r: Row, keys: dict[str, str], resources: dict[str, str]) -> str | None:
        return keys.get(r.get("api_key_id") or "")

    def output(self, r: Row) -> bool:
        return (r.get("token_type") or "") == "output"

    def stamp(self, r: Row, d: date) -> None:
        r["bucket_start"], r["bucket_end"] = _ts(d), _ts(d + DAY)


class OpenAIUsage(OpenAICosts):
    table = "openai_usage"
    qty_cols = (
        "input_tokens",
        "input_cached_tokens",
        "output_tokens",
        "num_model_requests",
        "images",
        "characters",
        "seconds",
    )
    cost_cols = ()

    def usd(self, r: Row) -> float:
        return 0.0


class AnthropicCost(Source):
    table, platform = "anthropic_cost", "anthropic"
    time_cols = ("bucket_start", "bucket_end", "data_refreshed_at")
    qty_cols, cost_cols = ("requests",), ("amount", "list_amount")

    def scope(self, r: Row) -> str | None:
        return r["workspace_id"]

    def app(self, r: Row, keys: dict[str, str], resources: dict[str, str]) -> str | None:
        return keys.get(r.get("api_key_id") or "")

    def usd(self, r: Row) -> float:
        return _num(r.get("amount")) / 100  # cents

    def stamp(self, r: Row, d: date) -> None:
        r["bucket_start"], r["bucket_end"], r["data_refreshed_at"] = _ts(d), _ts(d + DAY), _ts(d + DAY)


class AnthropicUsage(AnthropicCost):
    table = "anthropic_usage"
    qty_cols = ("uncached_input_tokens", "cache_creation_5m_input_tokens", "cache_creation_1h_input_tokens",
                "cache_read_input_tokens", "output_tokens", "requests")  # fmt: skip
    cost_cols = ()

    def usd(self, r: Row) -> float:
        return 0.0


class Cur(Source):
    table, platform = "aws_cur", "aws"
    time_cols = ("line_item_usage_start_date", "line_item_usage_end_date", "bill_billing_period_start_date",
                 "bill_billing_period_end_date", "identity_time_interval", "identity_line_item_id",
                 "billing_period")  # fmt: skip
    qty_cols = ("line_item_usage_amount", "line_item_normalized_usage_amount")
    cost_cols = ("line_item_unblended_cost", "line_item_blended_cost", "line_item_net_unblended_cost",
                 "pricing_public_on_demand_cost")  # fmt: skip

    def keep(self, r: Row) -> bool:
        product = dict(r.get("product") or [])
        bedrock = (r.get("line_item_product_code") or "").startswith("AmazonBedrock") or "bedrock" in str(
            product.get("product_name", "")
        ).lower()
        return bedrock and r.get("line_item_line_item_type") == "Usage"

    def scope(self, r: Row) -> str | None:
        return r["line_item_usage_account_id"]

    def app(self, r: Row, keys: dict[str, str], resources: dict[str, str]) -> str | None:
        tags = dict(r.get("resource_tags") or [])
        return tags.get("user_app_id") or resources.get(r.get("line_item_resource_id") or "")

    def model(self, r: Row) -> str:
        return str(dict(r.get("product") or []).get("model") or r.get("line_item_usage_type") or "")

    def output(self, r: Row) -> bool:
        return "output" in (r.get("line_item_usage_type") or "").lower()

    def stamp(self, r: Row, d: date) -> None:
        m = _month(d)
        r["line_item_usage_start_date"], r["line_item_usage_end_date"] = _naive(d), _naive(d + DAY)
        r["bill_billing_period_start_date"], r["bill_billing_period_end_date"] = _naive(m), _naive(_next_month(m))
        r["identity_time_interval"] = f"{d.isoformat()}T00:00:00Z/{(d + DAY).isoformat()}T00:00:00Z"
        r["billing_period"] = f"{d:%Y-%m}"


class Focus(Source):
    table, platform = "azure_costs", "azure"
    time_cols = ("ChargePeriodStart", "ChargePeriodEnd", "BillingPeriodStart", "BillingPeriodEnd",
                 "x_ServicePeriodStart", "x_ServicePeriodEnd", "x_BillingExchangeRateDate",
                 "billing_period")  # fmt: skip
    qty_cols = ("ConsumedQuantity", "PricingQuantity")
    cost_cols = ("BilledCost", "ContractedCost", "EffectiveCost", "ListCost", "x_BilledCostInUsd",
                 "x_ContractedCostInUsd", "x_EffectiveCostInUsd", "x_ListCostInUsd")  # fmt: skip

    def keep(self, r: Row) -> bool:
        return r.get("ServiceCategory") == "AI and Machine Learning"

    def scope(self, r: Row) -> str | None:
        return (r.get("SubAccountId") or "").rsplit("/", 1)[-1]

    def app(self, r: Row, keys: dict[str, str], resources: dict[str, str]) -> str | None:
        tags = json.loads(r.get("Tags") or "{}")
        return tags.get("app-id") or resources.get(r.get("ResourceName") or "")

    def model(self, r: Row) -> str:
        return str(json.loads(r.get("x_SkuDetails") or "{}").get("model") or r.get("x_SkuMeterName") or "")

    def output(self, r: Row) -> bool:
        return "outp" in (r.get("x_SkuMeterName") or "").lower()

    def usd(self, r: Row) -> float:
        return _num(r.get("BilledCost")) / CAD_PER_USD

    def stamp(self, r: Row, d: date) -> None:
        m = _month(d)
        r["ChargePeriodStart"], r["ChargePeriodEnd"] = _naive(d), _naive(d + DAY)
        r["BillingPeriodStart"], r["BillingPeriodEnd"] = _naive(m), _naive(_next_month(m))
        r["x_ServicePeriodStart"], r["x_ServicePeriodEnd"] = _naive(m), _naive(_next_month(m))
        r["x_BillingExchangeRateDate"] = _naive(m)
        r["billing_period"] = f"{d:%Y-%m}"


class GcpExport(Source):
    """The Cloud Billing export: no real rows yet, so templates are built from the dimension file."""

    table, platform = "gcp_billing", "gcp"
    time_cols = ("usage_start_time", "usage_end_time", "export_time", "invoice_month")
    qty_cols = ("usage_amount", "usage_amount_in_pricing_units")
    cost_cols = ("cost",)

    def scope(self, r: Row) -> str | None:
        return r["project_id"]

    def app(self, r: Row, keys: dict[str, str], resources: dict[str, str]) -> str | None:
        return json.loads(r.get("labels") or "{}").get("app-id") or resources.get(r["project_id"])

    def model(self, r: Row) -> str:
        return " ".join(r["sku_description"].split()[:4])

    def output(self, r: Row) -> bool:
        return "Output" in r["sku_description"]

    def usd(self, r: Row) -> float:
        return _num(r.get("cost")) / CAD_PER_USD

    def stamp(self, r: Row, d: date) -> None:
        r["usage_start_time"], r["usage_end_time"] = _ts(d), _ts(d + DAY)
        r["export_time"] = _ts(d + DAY) + timedelta(hours=6)
        r["invoice_month"] = f"{d:%Y%m}"


GEMINI: Final = {  # list price per 1M tokens in USD (today's), input / output
    "Gemini 3.5 Flash Lite": (0.1, 0.4),
    "Gemini 3.8 Flash": (0.3, 2.5),
}


def gcp_templates(dims: Row, apps: dict[str, Row]) -> list[Row]:
    """One line per project, model and input/output for a day, in the export's shape."""
    out: list[Row] = []
    for s in dims["scopes"]:
        if s["platform"] != "gcp":
            continue
        app = apps.get(s.get("app_id") or "")
        ai_studio = app is not None  # an app's own project is AI Studio; a team env project is Vertex
        vertex_apps = [a for a in apps.values() if a["team"] == s["team_env"].split("--")[0]] if not ai_studio else []
        callers = (
            [app]
            if ai_studio
            else [a for a in vertex_apps if a["short_name"] in ("trend-radar", "demand-ai", "llm-gateway")]
        )
        for caller in callers:
            if caller is None:
                continue
            for model, (pin, pout) in GEMINI.items():
                for kind, price, tokens in (("Input", pin, 120_000), ("Output", pout, 30_000)):
                    labels = {"app-id": caller["app_id"], "cost-center": caller["cost_center"], "env": "prod"}
                    out.append({
                        "billing_account_id": "DEMO00-000000-000000",
                        "service_id": "6F81-5844-456A" if not ai_studio else "AEFD-7695-64FA",
                        "service_description": "Gemini API" if ai_studio else "Vertex AI",
                        "sku_id": hashlib.md5(f"{model}{kind}".encode()).hexdigest()[:14].upper(),  # noqa: S324 - an id
                        "sku_description": f"{model} {kind} Text Tokens",
                        "project_id": s["scope_id"],
                        "project_name": s["scope_id"].removeprefix("hl--"),
                        "project_labels": json.dumps({"cost-center": caller["cost_center"], "env": "prod"}),
                        "labels": json.dumps(labels if not ai_studio else {}),
                        "location_region": "global",
                        "resource_name": None,
                        "cost_type": "regular",
                        "cost": tokens / 1e6 * price * CAD_PER_USD,
                        "currency": "CAD",
                        "credits_amount": 0.0,
                        "usage_amount": float(tokens),
                        "usage_unit": "count",
                        "usage_amount_in_pricing_units": tokens / 1e6,
                        "pricing_unit": "count",
                        "raw": None,
                    })  # fmt: skip
    return out


SOURCES: Final = (OpenAICosts(), OpenAIUsage(), AnthropicCost(), AnthropicUsage(), Cur(), Focus())
SKIP: Final = {"_row_key", "_ingested_at", "_source", "raw"}


def full_days(src: Source, rows: list[Row], today: date) -> set[date]:
    """The complete days a real table covers (today is still being filled in)."""
    days = {_day(r, src) for r in rows if src.keep(r)}
    return {d for d in days if d < today} or days


def templates(src: Source, rows: list[Row], full: set[date]) -> list[tuple[Row, float]]:
    """Real lines grouped by everything but time and amounts: (one line, its average per day).

    `full` is the set of days to average over; a vendor's cost and usage tables share one set,
    so their averages describe the same days and keep reconciling.
    """
    rows = [r for r in rows if src.keep(r) and _day(r, src) in full]
    skip = SKIP | set(src.time_cols) | set(src.qty_cols) | set(src.cost_cols)
    groups: dict[tuple, list[Row]] = defaultdict(list)
    for r in rows:
        groups[src.identity(r, skip)].append(r)
    out = []
    for members in groups.values():
        line = dict(members[0])
        for c in (*src.qty_cols, *src.cost_cols):
            vals = [m.get(c) for m in members]
            if all(v is None for v in vals):
                continue
            line[c] = sum(_num(v) for v in vals) / max(1, len(full))
        if src.table == "openai_costs" and not line.get("amount") and line.get("list_amount"):
            line["amount"] = line["list_amount"]  # the real org runs on complimentary tokens; the backfill pays list
        out.append((line, src.usd(line)))
    return out


def _day(r: Row, src: Source) -> date:
    v = r.get(src.time_cols[0])
    return v.date() if isinstance(v, datetime) else date.fromisoformat(str(v)[:10])


# --- generation ---------------------------------------------------------------------


def _scale(v: Any, f: float, typ: pa.DataType) -> Any:  # noqa: ANN401 - keeps the column's type
    if v is None:
        return None
    x = _num(v) * f
    if pa.types.is_integer(typ):
        return round(x)
    if pa.types.is_decimal(typ):
        return Decimal(f"{x:.{min(typ.scale, 12)}f}")
    return x


def _row_key(*parts: object) -> str:
    return hashlib.md5("|".join(map(str, parts)).encode()).hexdigest()  # noqa: S324 - a row key


def generate(
    src: Source, lines: list[tuple[Row, float]], schema: pa.Schema, ctx: Row, *, today: date, until: date
) -> list[Row]:
    """Every template line for every day from START up to (not including) `until`, the vendor's
    first real day, scaled by the app's calendar. `ago` counts from today, so the trend is anchored
    to the present."""

    types = {f.name: f.type for f in schema}
    out: list[Row] = []
    d = START
    while d < until:
        ago = (today - d).days
        weekend = 0.55 if d.weekday() >= 5 else 1.0
        for n, (line, _usd) in enumerate(lines):
            app = ctx["app_of"][id(line)]
            cfg = APPS.get(app, APPS[""])
            on = active(app, ago)
            if on == 0:
                continue
            model = src.model(line)
            base = ctx["share"].get((app, src.platform), 1.0)
            f = base * (1 + cfg["growth"]) ** (-ago / 365) * demand(app, d, ago) * weekend * on
            f *= noise(d, app, src.platform)
            qty_f = cost_f = f
            if app == "copywriter" and src.platform == "openai":  # the migration, three months ago
                if "4o" in model and "mini" not in model:
                    qty_f *= 3.0 if ago > 90 else 0.0
                elif "4.1-mini" in model:
                    qty_f *= 0.0 if ago > 90 else 3.0
                cost_f = qty_f
            if app == "care-bot" and ago < 60 and src.output(line):  # longer answers
                qty_f *= 1.8
                cost_f *= 1.8
            if app == "care-bot" and ago < 60 and src.table == "anthropic_cost":
                cost_f *= 1.4
            if app == "llm-gateway" and src.table == "anthropic_cost" and ago > 210:  # before prompt caching
                cost_f *= 1.35
            if model.startswith("Gemini 3.8") and ago > 240:  # before Google's price cut
                cost_f /= 0.6
            if app == "search" and src.table == "openai_costs" and ago in (77, 39):
                qty_f *= 1.07  # billing disagrees with the usage API (reconciliation)
                cost_f *= 1.07
            if qty_f == 0 and cost_f == 0:
                continue
            r = dict(line)
            for c in src.qty_cols:
                if c in r:
                    v = qty_f
                    if app == "llm-gateway" and src.table == "anthropic_usage" and ago > 210:
                        v *= 0.1 if c == "cache_read_input_tokens" else 1.6 if c == "uncached_input_tokens" else 1.0
                    if (
                        app == "care-bot"
                        and ago < 60
                        and src.table in ("openai_usage", "anthropic_usage")
                        and c == "output_tokens"
                    ):
                        v *= 1.8
                    r[c] = _scale(r[c], v, types[c])
            for c in src.cost_cols:
                if c in r:
                    r[c] = _scale(r[c], cost_f, types[c])
            src.stamp(r, d)
            key = _row_key(src.table, d, n)
            if "identity_line_item_id" in r:
                r["identity_line_item_id"] = key[:52]
            if "_row_key" in types:
                r["_row_key"] = key
            r["_ingested_at"] = ctx["now"]
            r["_source"] = f"{BACKFILL}{src.table}/month={d:%Y-%m}.json.gz"
            if "raw" in types:
                r["raw"] = None
            out.append(r)
        d += DAY
    return out


def _write(name: str, schema: pa.Schema, rows: list[Row]) -> int:
    """Replace the backfilled rows of one bronze table; the provider's own rows stay as they are.
    Held under the table's collector lock, so it never interleaves with a collector's commit."""
    with lock.exclusive(BY_TABLE[name].collector, wait=600):
        return _write_locked(name, schema, rows)


def _write_locked(name: str, schema: pa.Schema, rows: list[Row]) -> int:
    tbl = lake.table(name, schema)  # creates it, partitioned as bronze, if no real row came yet
    mine = StartsWith(term="_source", literal=BACKFILL)  # ty: ignore[missing-argument]
    if tbl.scan(row_filter=mine, selected_fields=("_source",), limit=1).to_arrow().num_rows:
        tbl.delete(delete_filter=mine)
    for i in range(0, len(rows), 50_000):
        tbl.append(pa.Table.from_pylist(rows[i : i + 50_000], schema=tbl.schema().as_arrow()))
    return len(rows)


def _jsonable(v: Any) -> Any:  # noqa: ANN401 - any provider value
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return str(v) if isinstance(v, Decimal) else v


def _land(table: str, rows: list[Row]) -> None:
    """The "originals": one gzipped JSON document per source and month under landing/backfill/."""
    s3 = boto3.client("s3")
    months: dict[str, list[Row]] = defaultdict(list)
    for r in rows:
        months[r["_source"]].append({k: _jsonable(v) for k, v in r.items() if k not in SKIP})
    for key, docs in months.items():
        s3.put_object(Bucket=lake.LANDING_BUCKET, Key=key, Body=gzip.compress(json.dumps(docs).encode()),
                      ContentType="application/json", ContentEncoding="gzip")  # fmt: skip


def _fx(now: datetime, before: date) -> list[Row]:
    """Real Bank of Canada rates for the days the collector hasn't fetched (its window starts later)."""
    names = ["FXUSDCAD"] + [f"FX{c}CAD" for c in fx.CURRENCIES if c != "CAD"]
    observed = fx._series(names, START - timedelta(days=10))  # the collector's own reader
    rows = []
    for day, values in observed.items():
        if date.fromisoformat(day) >= before or not (usd_cad := values.get("FXUSDCAD")):
            continue
        for currency in fx.CURRENCIES:
            rate = usd_cad if currency == "CAD" else usd_cad / v if (v := values.get(f"FX{currency}CAD")) else None
            if rate is None:
                continue
            rows.append({"rate_date": date.fromisoformat(day), "currency": currency, "units_per_usd": rate,
                         "series": "FXUSDCAD" if currency == "CAD" else f"FXUSDCAD/FX{currency}CAD",
                         "source": "bank-of-canada-valet", "_row_key": _row_key(day, currency), "_ingested_at": now,
                         "_source": f"{BACKFILL}fx_rates/bank-of-canada.json.gz", "raw": None})  # fmt: skip
    return rows


def _dims(real: Row, spend: dict[tuple[str, int], list[float]]) -> tuple[Row, Row]:
    """Dated budgets for the mock years, as two versions of the real registry document.

    Version one carries 2025's budgets from 2025-01-01, version two 2026's from 2026-01-01
    (effective_from: the change is dated, not silent). The real document is then put back, so from
    today the registry's own budgets (which are also the spend caps) apply again.
    """

    def budget(team_env: str, year: int) -> int:
        months = sorted(v for v in spend.get((team_env, year), []) if v > 0)
        median = months[len(months) // 2] if months else 0
        return max(50, round(median * 1.2 / 50) * 50)

    v1 = json.loads(json.dumps(real))
    v2 = json.loads(json.dumps(real))
    # The backfill asserts today's org already existed in 2025: its apps and their resources too,
    # or lines before the registry first saw a resource (an inference profile, say) would lose it.
    for section in ("apps", "scopes"):
        for row in v1[section]:
            row["effective_from"] = START.isoformat()
    for te1, te2 in zip(v1["team_envs"], v2["team_envs"], strict=True):
        te1["monthly_budget_usd"], te1["effective_from"] = budget(te1["team_env"], 2025), START.isoformat()
        te2["monthly_budget_usd"], te2["effective_from"] = budget(te2["team_env"], 2026), "2026-01-01"
    return v1, v2


def _first_real_days(raw: dict[str, list[Row]]) -> dict[str, date]:
    """Each table's first real day; a vendor's cost and usage share the earlier of their two, and
    a table with no real rows yet (the GCP export) takes the earliest of all."""
    first: dict[str, date] = {}
    for src in SOURCES:
        days = [_day(r, src) for r in raw[src.table] if src.keep(r)]
        if days:
            first[src.table] = min(days)
    for cost, usage in (("openai_costs", "openai_usage"), ("anthropic_cost", "anthropic_usage")):
        both = [first[t] for t in (cost, usage) if t in first]
        if both:
            first[cost] = first[usage] = min(both)
    earliest = min(first.values())
    for src in (*SOURCES, GcpExport()):
        first.setdefault(src.table, earliest)
    return first


def run() -> dict[str, int]:
    today = datetime.now(UTC).date()
    now = lake.now()
    s3 = boto3.client("s3")
    real_dims = json.loads(s3.get_object(Bucket=lake.LANDING_BUCKET, Key="_dims/helias-dims.json")["Body"].read())
    real_keys = json.loads(s3.get_object(Bucket=lake.LANDING_BUCKET, Key="_dims/key-lookup.json")["Body"].read())
    apps = {a["app_id"]: a for a in real_dims["apps"]}
    short = {a: apps[a]["short_name"] for a in apps}
    keys = {k["key_id"]: short[k["app_id"]] for k in real_keys["keys"] if k.get("key_id") and k["app_id"] in short}
    resources = {s["scope_id"]: short[s["app_id"]] for s in real_dims["scopes"] if s.get("app_id") in short}
    resources |= {r.removeprefix("hl--"): v for r, v in resources.items()}  # Foundry resource names
    team_env_of = {s["scope_id"]: s["team_env"] for s in real_dims["scopes"]}
    known_scopes = set(team_env_of)

    cat = lake.catalog()
    raw: dict[str, tuple[list[Row], pa.Schema]] = {}
    for src in SOURCES:
        real = cat.load_table((lake.NAMESPACE, src.table))
        rows = [r for r in real.scan().to_arrow().to_pylist() if not str(r.get("_source") or "").startswith(BACKFILL)]
        raw[src.table] = (rows, real.schema().as_arrow())
    until = _first_real_days({k: v[0] for k, v in raw.items()})
    log.info("backfilling up to each vendor's first real day: %s", {k: str(v) for k, v in until.items()})
    days = {src.table: full_days(src, raw[src.table][0], today) for src in SOURCES}
    for cost, usage in (("openai_costs", "openai_usage"), ("anthropic_cost", "anthropic_usage")):
        days[cost] = days[usage] = (days[cost] & days[usage]) or days[cost]
    plan: list[tuple[Source, list[tuple[Row, float]], pa.Schema]] = []
    for src in SOURCES:
        rows, schema = raw[src.table]
        plan.append((src, templates(src, rows, days[src.table]), schema))
    gcp = GcpExport()
    gcp_schema = gcp_billing.SCHEMA
    plan.append((gcp, [(t, gcp.usd(t)) for t in gcp_templates(real_dims, apps)], gcp_schema))

    # Which app each template line belongs to; lines of apps outside the registry (another
    # product's project, retired experiments) and outside every known team env are dropped.
    ctx: Row = {"now": now, "app_of": {}, "share": {}}
    totals: dict[tuple[str, str], float] = defaultdict(float)
    kept_plan = []
    for src, lines, schema in plan:
        kept = []
        for line, usd in lines:
            scope = src.scope(line)
            app_id_or_name = src.app(line, keys, resources)
            app = short.get(app_id_or_name or "", app_id_or_name or "")
            if scope not in known_scopes and not (src.platform == "aws" and app):
                continue
            if app and app not in APPS:
                continue
            if not runs_on(app, src.platform, src.model(line)):
                continue
            ctx["app_of"][id(line)] = app
            totals[(app, src.platform)] += usd
            kept.append((line, usd))
        kept_plan.append((src, kept, schema))
        platforms: dict[str, set[str]] = defaultdict(set)
    for app, platform in totals:
        platforms[app].add(platform)
    for (app, platform), total in totals.items():
        weight = CHANNEL_WEIGHT[platform] / sum(CHANNEL_WEIGHT[p] for p in platforms[app])
        target = APPS.get(app, APPS[""])["usd"] * weight
        ctx["share"][(app, platform)] = target / total if total > 0 else 1.0

    written: dict[str, int] = {}
    spend: dict[tuple[str, int], list[float]] = defaultdict(list)
    monthly: dict[tuple[str, str], float] = defaultdict(float)
    for src, lines, schema in kept_plan:
        rows = generate(src, lines, schema, ctx, today=today, until=until[src.table])
        for r in rows:
            scope = src.scope(r)
            te = team_env_of.get(scope or "", "")
            if te:
                monthly[(te, _day(r, src).strftime("%Y-%m"))] += src.usd(r)
        _land(src.table, rows)
        written[src.table] = _write(src.table, schema, rows)
        log.info("bronze.%s: %d backfilled rows, to %s", src.table, written[src.table], until[src.table])
    for (te, month), usd in monthly.items():
        spend[(te, int(month[:4]))].append(usd)
    fx_table = cat.load_table((lake.NAMESPACE, "fx_rates"))
    real_fx = [r["rate_date"] for r in fx_table.scan(selected_fields=("rate_date", "_source")).to_arrow().to_pylist()
               if not str(r["_source"] or "").startswith(BACKFILL)]  # fmt: skip
    written["fx_rates"] = _write("fx_rates", fx.SCHEMA, _fx(now, min(real_fx) if real_fx else today))

    v1, v2 = _dims(real_dims, spend)
    # Three S3 versions: 2025's org and budgets, 2026's budgets, then the registry's own. History
    # orders versions by LastModified, which has one-second resolution: space them apart.
    for doc in (v1, v2, real_dims):
        s3.put_object(Bucket=lake.LANDING_BUCKET, Key=f"{lake.DIMS_PREFIX}helias-dims.json",
                      Body=json.dumps(doc).encode(), ContentType="application/json")  # fmt: skip
        time.sleep(2)
    return written


def restate(period: str, factor: float = 0.97) -> int:
    """A provider correction to a closed month: the backfilled CUR lines of one billing period
    redelivered with costs times `factor`, as AWS does after a credit. The next incremental refresh
    rebuilds only that month, and month close logs the change as a restatement."""
    tbl = lake.catalog().load_table((lake.NAMESPACE, "aws_cur"))
    mine = And(
        EqualTo(term="billing_period", literal=period),  # ty: ignore[missing-argument]
        StartsWith(term="_source", literal=BACKFILL),  # ty: ignore[missing-argument]
    )
    data = tbl.scan(row_filter=mine).to_arrow()
    rows = data.to_pylist()
    for r in rows:
        for c in Cur.cost_cols:
            if r.get(c) is not None:
                r[c] = r[c] * factor
        r["_ingested_at"] = lake.now()
    tbl.overwrite(pa.Table.from_pylist(rows, schema=data.schema), overwrite_filter=mine)
    log.info("redelivered aws_cur %s: %d backfilled lines at %.0f%% of their cost", period, len(rows), factor * 100)
    return len(rows)


def reset() -> None:
    """Remove every backfilled row (the provider's own rows stay); the next refresh rebuilds."""
    cat = lake.catalog()
    mine = StartsWith(term="_source", literal=BACKFILL)  # ty: ignore[missing-argument]
    for name in (*(s.table for s in SOURCES), "gcp_billing", "fx_rates"):
        try:
            tbl = cat.load_table((lake.NAMESPACE, name))
        except NoSuchTableError:
            continue
        tbl.delete(delete_filter=mine)
        log.info("bronze.%s: backfill removed", name)


def main(argv: Iterable[str] | None = None) -> None:
    import sys  # noqa: PLC0415

    args = list(argv if argv is not None else sys.argv[1:])
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(message)s")
    if medallion.HISTORY_START > START:
        sys.exit(f"HISTORY_START is {medallion.HISTORY_START}; set it to {START} so the refresh covers the backfill")
    if "--reset" in args:
        reset()
    elif "--restate" in args:  # e.g. --restate 2025-10
        with lock.exclusive("aws_cur", wait=600):
            restate(args[args.index("--restate") + 1])
        with lock.exclusive("medallion", wait=900):
            log.info("medallion (incremental): %s tables written", medallion.refresh())
            monitor.run()
        return
    else:
        log.info("backfilled: %s", run())
    with lock.exclusive("medallion", wait=900):  # the scheduled refresh waits for this one
        log.info("medallion: %s tables written", medallion.refresh(full=True))
        monitor.run()


if __name__ == "__main__":
    main()
