"""Backfill the live lake with two years of mock provider history, before the real data began.

    HISTORY_START=2025-01-01 python -m helias_collectors.backfill            # write, then refresh
    HISTORY_START=2025-01-01 python -m helias_collectors.backfill --reset    # remove the backfill
    HISTORY_START=2025-01-01 python -m helias_collectors.backfill --restate 2025-10
    python -m helias_collectors.backfill --roll                                # what the Lambda runs

Writes raw rows into bronze in each provider's own shape (OpenAI costs and usage, Claude cost and
usage reports, AWS CUR 2.0, Azure FOCUS, the GCP billing export) for every day from 2025-01-01 up
through today, plus the real Bank of Canada FX history the collector hasn't fetched, and dated
budgets for the mock years. The mock traffic then keeps running: the mock-traffic Lambda calls
roll() hourly, which rewrites yesterday and today (today scaled by how much of it has passed) and
fills any gap. Mock lines sit on the same days as the real dummy traffic and add to it. Then the real medallion refresh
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
                             Google cutting Gemini 3.8 Flash by 40% two months after launch; two days where OpenAI's
                             billing disagrees with its usage API by 7% (for reconciliation)

Point in time: no line is billed to a model before it shipped. Each of today's models has a
lineage of the models before it (LINEAGES, release dates and prices from models.dev); a line
runs on the newest generation its app had adopted that day, renamed in every column that names
the model and priced at that generation's list price.

The GCP export has no real rows yet, so its lines are built from the collector's own schema.
Noise is seeded per day, app and platform, so a usage line and its cost line move together.
"""

import gzip
import hashlib
import json
import logging
import random
import time
import uuid
from collections import defaultdict
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from typing import TYPE_CHECKING, Any, Final

import boto3
import pyarrow as pa
from pyiceberg.exceptions import NoSuchTableError
from pyiceberg.expressions import And, EqualTo, GreaterThanOrEqual, LessThan, NotStartsWith, StartsWith

from helias_collectors import fx, gcp_billing, lake, lock, medallion, monitor
from helias_collectors.sources import BY_TABLE

if TYPE_CHECKING:
    from collections.abc import Iterable

log = logging.getLogger(__name__)

BACKFILL: Final = lake.BACKFILL_PREFIX
START: Final = date(2025, 1, 1)
# The day the history was first generated. The trend and every dated event ("three months ago")
# count from it, not from the run date, so a re-run and the hourly roll (roll) reproduce the same
# days, and days after it continue the trend. Templates average real lines from before it.
ANCHOR: Final = date(2026, 12, 26)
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


# --- model generations ----------------------------------------------------------------
#
# Point in time: a line is never billed to a model before that model shipped. The templates
# are today's models, so each one gets its lineage, the models the same app would have run
# before it. On a backfill day a line becomes the newest generation the app had adopted: each
# release is picked up a few weeks after launch (ADOPTION_LAG, fixed per app and model). Every
# column that names the model is rewritten, and cost follows that generation's own list price
# per token type, so unit prices on the dashboard are the prices of the day.
#
# Release dates and list prices (USD per 1M input, output, cached-input tokens) are from
# models.dev (https://models.dev/api.json). Models it no longer lists are marked *, from the
# vendor's launch announcement and price list at the time.


@dataclass(frozen=True)
class Gen:
    """One model generation: when it shipped, what the bill calls it, and its list price."""

    released: date
    api: str  # the id an API reports (OpenAI, Anthropic) or an Azure deployment is named after
    label: str  # the name in a cloud bill: Bedrock product, Azure meter, GCP SKU
    price: tuple[float, float, float]  # USD per 1M input, output, cached-input tokens


def _gen(released: str, api: str, label: str, *price: float) -> Gen:
    return Gen(date.fromisoformat(released), api, label, (price[0], price[1], price[2]))


LINEAGES: Final[dict[str, tuple[Gen, ...]]] = {
    "openai-flagship": (  # today gpt-5.5
        _gen("2024-08-06", "gpt-4o-2024-08-06", "", 2.5, 10, 1.25),
        _gen("2025-04-14", "gpt-4.1-2025-04-14", "", 2, 8, 0.5),
        _gen("2025-08-07", "gpt-5-2025-08-07", "", 1.25, 10, 0.125),
        _gen("2025-12-11", "gpt-5.2-2025-12-11", "", 1.75, 14, 0.175),
        _gen("2026-03-05", "gpt-5.4-2026-03-05", "", 2.5, 15, 0.25),
        _gen("2026-04-23", "gpt-5.5-2026-04-23", "", 5, 30, 0.5),
    ),
    "openai-mini": (  # today gpt-4.1-mini
        _gen("2024-07-18", "gpt-4o-mini-2024-07-18", "", 0.15, 0.6, 0.075),
        _gen("2025-04-14", "gpt-4.1-mini-2025-04-14", "", 0.4, 1.6, 0.1),
    ),
    "azure-mini": (  # today the gpt-4.1-mini deployment
        _gen("2024-07-18", "gpt-4o-mini", "gpt 4o mini", 0.15, 0.6, 0.075),
        _gen("2025-04-14", "gpt-4.1-mini", "gpt 4.1 mini", 0.4, 1.6, 0.1),
    ),
    "anthropic-sonnet": (  # today claude-sonnet-5-6
        _gen("2024-10-22", "claude-3-5-sonnet-20241022", "", 3, 15, 0.3),  # *
        _gen("2025-02-24", "claude-3-7-sonnet-20250219", "", 3, 15, 0.3),  # *
        _gen("2025-05-22", "claude-sonnet-4-20250514", "", 3, 15, 0.3),  # *
        _gen("2025-09-29", "claude-sonnet-4-5-20250929", "", 3, 15, 0.3),
        _gen("2026-02-17", "claude-sonnet-4-6", "", 3, 15, 0.3),
        _gen("2026-06-29", "claude-sonnet-5", "", 2, 10, 0.2),
        _gen("2026-09-28", "claude-sonnet-5-5", "", 2, 10, 0.1),
        _gen("2026-12-21", "claude-sonnet-5-6", "", 2, 10, 0.1),
    ),
    "anthropic-haiku": (  # today claude-haiku-5-5
        _gen("2024-10-22", "claude-3-5-haiku-20241022", "", 0.8, 4, 0.08),
        _gen("2025-10-15", "claude-haiku-4-5-20251001", "", 1, 5, 0.1),
        _gen("2026-10-07", "claude-haiku-5-5", "", 0.1, 0.5, 0.01),
    ),
    "bedrock-haiku": (  # today Claude Haiku 4.5 on Bedrock (regional prices)
        _gen("2024-11-04", "", "Claude 3.5 Haiku", 0.8, 4, 0.08),
        _gen("2025-10-15", "", "Claude Haiku 4.5", 1.1, 5.5, 0.11),
    ),
    "gemini-flash": (  # today Gemini 3.8 Flash
        _gen("2024-05-14", "", "Gemini 1.5 Flash", 0.075, 0.3, 0.01875),  # *
        _gen("2025-02-05", "", "Gemini 2.0 Flash", 0.1, 0.4, 0.025),  # *
        _gen("2025-06-17", "", "Gemini 2.5 Flash", 0.3, 2.5, 0.03),
        _gen("2025-12-17", "", "Gemini 3 Flash", 0.5, 3, 0.05),
        _gen("2026-05-19", "", "Gemini 3.5 Flash", 1.5, 7.5, 0.15),
        _gen("2026-09-02", "", "Gemini 3.8 Flash", 1.5, 7.5, 0.15),
    ),
    "gemini-flash-lite": (  # today Gemini 3.5 Flash Lite; no Lite tier before 2.0
        _gen("2025-02-25", "", "Gemini 2.0 Flash Lite", 0.075, 0.3, 0.01875),
        _gen("2025-07-22", "", "Gemini 2.5 Flash Lite", 0.1, 0.4, 0.01),
        _gen("2026-05-07", "", "Gemini 3.1 Flash Lite", 0.25, 1.5, 0.025),
        _gen("2026-07-21", "", "Gemini 3.5 Flash Lite", 0.3, 2.5, 0.03),
    ),
}
# Which lineage a template line's model belongs to, per platform (the model as Source.model reads it).
LINEAGE_OF: Final[dict[tuple[str, str], str]] = {
    ("openai", "gpt-5.5"): "openai-flagship",
    ("openai", "gpt-4.1-mini"): "openai-mini",
    ("azure", "gpt-4.1-mini"): "azure-mini",
    ("anthropic", "claude-sonnet-5-6"): "anthropic-sonnet",
    ("anthropic", "claude-haiku-5-5"): "anthropic-haiku",
    ("aws", "Claude Haiku 4.5"): "bedrock-haiku",
    ("gcp", "Gemini 3.8 Flash"): "gemini-flash",
    ("gcp", "Gemini 3.5 Flash Lite"): "gemini-flash-lite",
}
ADOPTION_LAG: Final = (7, 42)  # days after launch an app moves to a new generation
GEMINI_PRICE_CUT: Final = date(2026, 11, 1)  # Google cuts Gemini 3.8 Flash by 40%, two months after launch


def lineage(platform: str, model: str) -> str | None:
    """The lineage of a template line's model ("gpt-5.5-2026-04-23" is gpt-5.5), if it has one."""
    for (p, m), name in LINEAGE_OF.items():
        if p == platform and (model == m or model.startswith((f"{m}-2", f"{m} "))):
            return name
    return None


def generation(name: str, app: str, d: date) -> Gen | None:
    """The generation of a lineage an app ran on day d: the newest it had adopted, or None
    before the lineage's first model shipped."""
    chosen = None
    for i, g in enumerate(LINEAGES[name]):
        lo, hi = ADOPTION_LAG
        lag = 0 if i == 0 else lo + int(hashlib.md5(f"{app}|{g.api or g.label}".encode()).hexdigest(), 16) % (hi - lo)  # noqa: S324
        if g.released + timedelta(days=lag) <= d:
            chosen = g
    return chosen


def price_ratio(old: Gen, new: Gen, kind: str) -> float:
    """What a token of `kind` (input, output, cached, or blend for lines without a token type)
    cost on `old` relative to `new`."""
    if kind == "blend":  # three input tokens per output token, the traffic's usual mix
        return (3 * old.price[0] + old.price[1]) / (3 * new.price[0] + new.price[1])
    i = {"input": 0, "output": 1, "cached": 2}[kind]
    return old.price[i] / new.price[i]


def _code(*parts: str, n: int = 14) -> str:
    """A stable made-up identifier (marketplace product code, SKU, meter id) for a generation."""
    return hashlib.md5("|".join(parts).encode()).hexdigest()[:n]  # noqa: S324 - an id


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

    def kind(self, r: Row) -> str:
        """The token type a line is priced as: input, output, cached, or blend."""
        return "output" if self.output(r) else "input"

    def rename(self, r: Row, old: Gen, new: Gen, ratio: float, types: dict[str, pa.DataType]) -> None:
        """Rewrite every column that names the model (and any unit price) from `old` to `new`."""
        raw = str(r.get("model") or "")
        r["model"] = new.api
        if r.get("line_item"):
            r["line_item"] = str(r["line_item"]).replace(raw, new.api)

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

    def kind(self, r: Row) -> str:
        t = str(r.get("token_type") or r.get("line_item") or "").lower()
        if "output" in t:
            return "output"
        return "cached" if "cache" in t and "write" not in t else "input"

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

    def kind(self, r: Row) -> str:
        return "blend"  # the cost report's lines are per model, not per token type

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

    def kind(self, r: Row) -> str:
        t = (r.get("line_item_usage_type") or "").lower()
        return "output" if "output" in t else "cached" if "cacheread" in t else "input"

    def rename(self, r: Row, old: Gen, new: Gen, ratio: float, types: dict[str, pa.DataType]) -> None:
        # Claude on Bedrock is a Marketplace product per model: its own product code and SKU.
        r["product"] = [(k, str(v).replace(old.label, new.label)) for k, v in r.get("product") or []]
        code = _code("bedrock", new.label, n=25)
        for c in ("line_item_product_code", "product_servicecode"):
            if r.get(c):
                r[c] = code
        if r.get("product_sku"):
            r["product_sku"] = _code("sku", new.label, str(r.get("line_item_usage_type")), n=16).upper()
        for c in ("line_item_unblended_rate", "line_item_blended_rate", "pricing_public_on_demand_rate"):
            if r.get(c) not in (None, ""):
                r[c] = f"{_num(r[c]) * ratio:.10f}"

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

    def kind(self, r: Row) -> str:
        t = (r.get("x_SkuMeterName") or "").lower()
        return "output" if "outp" in t else "cached" if "cach" in t else "input"

    def rename(self, r: Row, old: Gen, new: Gen, ratio: float, types: dict[str, pa.DataType]) -> None:
        tags = json.loads(r.get("Tags") or "{}")
        if "deployment" in tags:
            tags["deployment"] = new.api
            r["Tags"] = json.dumps(tags, separators=(",", ":"))
        r["x_SkuDetails"] = json.dumps({**json.loads(r.get("x_SkuDetails") or "{}"), "model": new.api})
        meter = str(r.get("x_SkuMeterName") or "").replace(old.label, new.label)
        r["x_SkuMeterName"] = meter
        r["x_SkuMeterId"] = str(uuid.UUID(hashlib.md5(meter.encode()).hexdigest()))  # noqa: S324 - an id
        r["SkuId"] = _code("sku", new.api, n=12).upper()
        if r.get("SkuPriceId"):
            r["SkuPriceId"] = f"{r['SkuId']}_{str(r['SkuPriceId']).split('_', 1)[-1]}"
        for c in ("ListUnitPrice", "ContractedUnitPrice", "x_BilledUnitPrice", "x_EffectiveUnitPrice"):
            if c in r:
                r[c] = _scale(r[c], ratio, types[c])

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
        return str(r["sku_description"]).rsplit(" Input", 1)[0].rsplit(" Output", 1)[0]

    def output(self, r: Row) -> bool:
        return "Output" in r["sku_description"]

    def rename(self, r: Row, old: Gen, new: Gen, ratio: float, types: dict[str, pa.DataType]) -> None:
        r["sku_description"] = str(r["sku_description"]).replace(old.label, new.label)
        r["sku_id"] = _code(r["sku_description"]).upper()

    def usd(self, r: Row) -> float:
        return _num(r.get("cost")) / CAD_PER_USD

    def stamp(self, r: Row, d: date) -> None:
        r["usage_start_time"], r["usage_end_time"] = _ts(d), _ts(d + DAY)
        r["export_time"] = _ts(d + DAY) + timedelta(hours=6)
        r["invoice_month"] = f"{d:%Y%m}"


GEMINI: Final = {  # today's list price per 1M tokens in USD (models.dev), input / output
    "Gemini 3.5 Flash Lite": (0.3, 2.5),
    "Gemini 3.8 Flash": (1.5, 7.5),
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
                        "sku_id": _code(f"{model} {kind} Text Tokens").upper(),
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
    src: Source,
    lines: list[tuple[Row, float]],
    schema: pa.Schema,
    ctx: Row,
    *,
    until: date,
    start: date = START,
    partial: dict[date, float] | None = None,
) -> list[Row]:
    """Every template line for every day from `start` up to (not including) `until`, scaled by the
    app's calendar. `ago` counts from ANCHOR, so a day comes out the same whenever it is generated.
    `partial` scales a day still in progress (today) by the share of it that has passed."""

    types = {f.name: f.type for f in schema}
    out: list[Row] = []
    d = start
    while d < until:
        ago = (ANCHOR - d).days
        weekend = (0.55 if d.weekday() >= 5 else 1.0) * (partial or {}).get(d, 1.0)
        for n, (line, _usd) in enumerate(lines):
            app = ctx["app_of"][id(line)]
            cfg = APPS.get(app, APPS[""])
            on = active(app, ago)
            if on == 0:
                continue
            model = src.model(line)
            # The generation of the model this app ran that day (point in time; see LINEAGES).
            gen = current = None
            if name := lineage(src.platform, model):
                current = LINEAGES[name][-1]
                gen = generation(name, app, d)
                if gen is None:
                    continue  # the model's line didn't exist yet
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
            ratio = price_ratio(gen, current, src.kind(line)) if gen and current and gen is not current else 1.0
            cost_f *= ratio
            if gen is not None and gen.label == "Gemini 3.8 Flash" and d < GEMINI_PRICE_CUT:
                cost_f /= 0.6  # before Google's price cut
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
            if gen and current and gen is not current:
                src.rename(r, current, gen, ratio, types)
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


def budget_for(months: list[float]) -> int:
    """A budget a finance team would set from a year of monthly spend: the median month plus 20%,
    to the nearest $50."""
    months = sorted(v for v in months if v > 0)
    median = months[len(months) // 2] if months else 0
    return max(50, round(median * 1.2 / 50) * 50)


# Budget periods of the mock years: finance sets 2025's budget in January and re-forecasts it at
# mid-year, as spend grows; from 2026-01-01 the registry's own finance budgets apply.
BUDGET_PERIODS: Final = (date(2025, 1, 1), date(2025, 7, 1))


def _dims(real: Row, spend: dict[tuple[str, date], list[float]]) -> list[Row]:
    """Dated versions of the real registry document for the mock years, oldest first.

    One per BUDGET_PERIODS entry, with budgets sized from that period's spend (budget_for), and
    today's org (apps and resources with effective_from 2025-01-01, so lines before the registry
    first saw a resource still attribute). Then the registry's finance budgets
    (finance_budget_usd), in force from 2026-01-01. The real document is put back after these.
    """
    docs = []
    for period in BUDGET_PERIODS:
        doc = json.loads(json.dumps(real))
        for section in ("apps", "scopes"):
            for row in doc[section]:
                row["effective_from"] = START.isoformat()
        for te in doc["team_envs"]:
            te["monthly_budget_usd"] = budget_for(spend.get((te["team_env"], period), []))
            te["effective_from"] = period.isoformat()
        docs.append(doc)
    current = json.loads(json.dumps(real))
    for te in current["team_envs"]:
        te["effective_from"] = "2026-01-01"
    return [*docs, current]


def _budget_period(month: str) -> date:
    """The budget period a month ("2025-08") falls in; 2026 is one period."""
    d = date.fromisoformat(f"{month}-01")
    return max((p for p in (*BUDGET_PERIODS, date(2026, 1, 1)) if p <= d), default=BUDGET_PERIODS[0])


def _first_real_days_now() -> dict[str, date]:
    """_first_real_days over the lake as it is now (provider rows only)."""
    cat = lake.catalog()
    raw = {}
    for src in SOURCES:
        rows = cat.load_table((lake.NAMESPACE, src.table)).scan().to_arrow().to_pylist()
        raw[src.table] = [r for r in rows if not str(r.get("_source") or "").startswith(BACKFILL)]
    return _first_real_days(raw)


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


def _prepare(now: datetime) -> tuple[list[tuple[Source, list[tuple[Row, float]], pa.Schema]], Row, Row, dict[str, str]]:
    """The generation plan: each source's template lines (real lines from before ANCHOR, averaged
    per day) for the registry's apps, and each app's share of its target spend per platform.
    Returns (plan, ctx for generate, the registry document, team env per scope)."""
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
        delivered = real.scan(row_filter=NotStartsWith(term="_source", literal=BACKFILL))  # ty: ignore[missing-argument]
        rows = delivered.to_arrow().to_pylist()
        raw[src.table] = (rows, real.schema().as_arrow())
    days = {src.table: full_days(src, raw[src.table][0], ANCHOR) for src in SOURCES}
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

    return kept_plan, ctx, real_dims, team_env_of


def run() -> dict[str, int]:
    """The whole history, START through today (today as far as it has gone), every table replaced."""
    now = lake.now()
    today = now.date()
    s3 = boto3.client("s3")
    cat = lake.catalog()
    kept_plan, ctx, real_dims, team_env_of = _prepare(now)
    written: dict[str, int] = {}
    spend: dict[tuple[str, date], list[float]] = defaultdict(list)
    monthly: dict[tuple[str, str], float] = defaultdict(float)
    for src, lines, schema in kept_plan:
        rows = generate(src, lines, schema, ctx, until=today + DAY, partial={today: day_passed(now)})
        for r in rows:
            scope = src.scope(r)
            te = team_env_of.get(scope or "", "")
            if te:
                monthly[(te, _day(r, src).strftime("%Y-%m"))] += src.usd(r)
        _land(src.table, rows)
        written[src.table] = _write(src.table, schema, rows)
        log.info("bronze.%s: %d backfilled rows, through %s", src.table, written[src.table], today)
    for (te, month), usd in monthly.items():
        spend[(te, _budget_period(month))].append(usd)
    budgets = {te: budget_for(spend.get((te, date(2026, 1, 1)), [])) for te in sorted({te for te, _ in spend})}
    log.info("2026 spend suggests these finance_budget_usd values: %s", budgets)
    fx_table = cat.load_table((lake.NAMESPACE, "fx_rates"))
    real_fx = [r["rate_date"] for r in fx_table.scan(selected_fields=("rate_date", "_source")).to_arrow().to_pylist()
               if not str(r["_source"] or "").startswith(BACKFILL)]  # fmt: skip
    written["fx_rates"] = _write("fx_rates", fx.SCHEMA, _fx(now, min(real_fx) if real_fx else today))

    # Dated S3 versions (see _dims), then the registry's own document. History orders versions
    # by LastModified, which has one-second resolution: space them apart.
    for doc in (*_dims(real_dims, spend), real_dims):
        s3.put_object(Bucket=lake.LANDING_BUCKET, Key=f"{lake.DIMS_PREFIX}helias-dims.json",
                      Body=json.dumps(doc).encode(), ContentType="application/json")  # fmt: skip
        time.sleep(2)
    return written


def day_passed(now: datetime) -> float:
    """How much of now's UTC day has gone: today's mock lines grow through the day, as a
    provider's running day does, and are complete at the next run after midnight."""
    return (now - _ts(now.date())).total_seconds() / 86400


def roll_start(last: date | None, today: date) -> date:
    """The first day a roll rewrites: the day after the last mock day (filling any gap a missed
    run, or the old cut-over at each vendor's first real day, left), and always yesterday, whose
    last write was partial. A table with no mock lines at all starts at ANCHOR; the years before
    it are the full backfill's (run)."""
    yesterday = today - DAY
    return min(last + DAY if last else ANCHOR, yesterday)


def _time_literal(tbl_schema: pa.Schema, column: str, d: date) -> str:
    """`d` at midnight in the column's own flavour: CUR and FOCUS store naive UTC timestamps."""
    typ = tbl_schema.field(column).type
    return (_ts(d) if getattr(typ, "tz", None) else _naive(d)).isoformat()


def _last_mock_day(src: Source) -> date | None:
    try:
        tbl = lake.catalog().load_table((lake.NAMESPACE, src.table))
    except NoSuchTableError:
        return None
    col = src.time_cols[0]
    mine = StartsWith(term="_source", literal=BACKFILL)  # ty: ignore[missing-argument]
    days = tbl.scan(row_filter=mine, selected_fields=(col,)).to_arrow()[col].to_pylist()
    return max((_day({col: v}, src) for v in days if v is not None), default=None)


def _replace_days(src: Source, schema: pa.Schema, rows: list[Row], start: date) -> int:
    """Swap the mock lines from `start` on for `rows`, in one commit (a refresh never sees the
    days missing). Provider rows are untouched."""
    tbl = lake.table(src.table, schema)
    arrow = tbl.schema().as_arrow()
    col = src.time_cols[0]
    window = And(
        StartsWith(term="_source", literal=BACKFILL),  # ty: ignore[missing-argument]
        GreaterThanOrEqual(term=col, literal=_time_literal(arrow, col, start)),  # ty: ignore[missing-argument]
    )
    with tbl.transaction() as tx:
        tx.delete(delete_filter=window)
        if rows:
            tx.append(pa.Table.from_pylist(rows, schema=arrow))
    return len(rows)


def roll(now: datetime | None = None, *, wait: float = 120) -> dict[str, int]:
    """Keep the mock traffic running: every table's mock lines from roll_start through today, today
    as far as it has gone. Run hourly (the mock-traffic Lambda); each run is idempotent and
    catches up after a gap. A table whose collector holds its lock is skipped until the next run."""
    now = now or lake.now()
    today = now.date()
    plan, ctx, _, _ = _prepare(now)
    written: dict[str, int] = {}
    for src, lines, schema in plan:
        start = roll_start(_last_mock_day(src), today)
        rows = generate(src, lines, schema, ctx, start=start, until=today + DAY, partial={today: day_passed(now)})
        for r in rows:  # one original per day, rewritten while the day is in progress
            r["_source"] = f"{BACKFILL}{src.table}/day={_day(r, src)}.json.gz"
        try:
            with lock.exclusive(BY_TABLE[src.table].collector, wait=wait):
                written[src.table] = _replace_days(src, schema, rows, start)
        except lock.LockBusyError:
            log.info("bronze.%s: its collector is busy; the next roll catches up", src.table)
            continue
        _land(src.table, rows)
        log.info("bronze.%s: %d mock rows, %s through %s", src.table, len(rows), start, today)
    return written


def rebaseline_closes(before: date) -> None:
    """Forget month close and restatements for months that hold only backfilled history.

    A backfill regenerates those months, so comparing them with their last close would log every
    regeneration as a restatement. The refresh that follows closes them again from the new figures.
    Months with real data (from `before`, the first real month) keep their close and log.
    """
    cat = lake.catalog()
    for name in ("month_close", "restatements"):
        try:
            tbl = cat.load_table((lake.GOLD, name))
        except NoSuchTableError:
            continue
        tbl.delete(delete_filter=LessThan(term="usage_month", literal=before.isoformat()))  # ty: ignore[missing-argument]
        log.info("gold.%s: closes before %s re-baselined", name, before)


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
    elif "--roll" in args:
        log.info("rolled: %s", roll())
        return
    else:
        log.info("backfilled: %s", run())
        rebaseline_closes(_month(min(_first_real_days_now().values())))
    with lock.exclusive("medallion", wait=900):  # the scheduled refresh waits for this one
        log.info("medallion: %s tables written", medallion.refresh(full=True))
        monitor.run()


if __name__ == "__main__":
    main()
