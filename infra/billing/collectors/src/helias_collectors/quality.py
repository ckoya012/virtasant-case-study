"""Data-quality checks after every refresh that wrote gold, run with Great Expectations.

Each check is a set of Great Expectations expectations validated on a pandas frame of
the months the refresh rebuilt. Two kinds of frame:

    aggregates   Athena sums compared across layers (cheap: no rows move)
        staging_vs_silver    per source and month: lines, billed and list cost before and after
                             attribution. Catches join fan-out and dropped lines.
        silver_vs_gold       per month: USD, list USD, lines, usage tokens.
        monthly_vs_daily     per month: spend_monthly total = spend_daily total.
    rows         silver and gold rows of the rebuilt months, read from Iceberg
        cost_line            unique line ids, USD on every line, valid channel, attribution,
                             token type, currency, team env and app id; known models.
        usage_line           unique line ids, non-negative tokens and requests.
        spend_monthly        volume + price + new + stopped + other = change, on every row.
        attribution          share of spend with no app, per month.
        reconciliation       settled usage-API vs billing-API comparisons that disagree.

    check (dq_results)          frame                expectation                             severity
    enrichment_conservation     staging_vs_silver    lines equal; cost, list within 1e-9    fail
    silver_gold_conservation    silver_vs_gold       lines equal; USD, list, tokens 1e-9    fail
    monthly_daily_conservation  monthly_vs_daily     totals within 1e-9                     fail
    drivers_exact               spend_monthly        residual within 1e-9                   fail
    line_id_unique              cost_line, usage_line   line_id unique                      fail
    fx_coverage                 cost_line            cost_usd not null                      fail
    valid_values                cost_line, usage_line   value sets and patterns             fail
    unmapped_models             cost_line, usage_line   model_mapped is true                warn
    attribution_coverage        attribution          no-app share <= 10%                    warn
    reconciliation              reconciliation       status = match                         warn

Every expectation is one row in gold.dq_results (one run_id per refresh); its failures go
to CloudWatch as Helias/Billing DQFailures and DQWarnings (alarmed). Returns the failure
messages, which fail the refresh. Great Expectations is imported on first use, so the
collectors that never run checks don't pay for it.
"""

import os
import uuid
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import TYPE_CHECKING, Any, Final

import boto3
import pyarrow as pa
from pyiceberg.exceptions import NoSuchTableError
from pyiceberg.expressions import In

from helias_collectors import contracts, lake
from helias_collectors.sources import SILVER_SOURCES

if TYPE_CHECKING:
    from datetime import date

    import pandas as pd

CATALOG: Final = '"s3tablescatalog/helias-billing"'
NAMESPACE: Final = lake.METRICS_NAMESPACE
ATTRIBUTION_WARN: Final = 0.10
TOLERANCE: Final = 1e-9  # relative, against max(1, |a|, |b|): float sums, not money rounding

CHANNELS: Final = ["openai", "anthropic", "gemini", "vertex", "bedrock", "azure-openai"]
ATTRIBUTIONS: Final = [
    "api-key", "resource-tag", "resource-name", "request-label", "principal-tag",
    "resource-id", "app-project", "team-scope", "unattributed",
]  # fmt: skip
TOKEN_TYPES: Final = ["input", "cached_input", "cache_write", "output", "mixed", "other"]
TEAM_ENV_RE: Final = r"^[a-z][a-z0-9]*(?:-[a-z0-9]+)*--[a-z][a-z0-9]*$"  # naming.py: {team}--{env}
APP_ID_RE: Final = r"^app\d{4}$"
CURRENCY_RE: Final = r"^[A-Z]{3}$"
TOKEN_COLUMNS: Final = ("input_tokens", "cached_input_tokens", "cache_write_tokens", "output_tokens", "requests")

type Athena = Callable[[str], list[list[str | None]]]


@dataclass(frozen=True, slots=True)
class Check:
    """One expectation: which dq_results check it belongs to and which frame it validates."""

    name: str
    frame: str
    expectation: str  # Great Expectations class name, e.g. ExpectColumnValuesToBeUnique
    kwargs: dict[str, Any]
    warn: bool = False


@dataclass(frozen=True, slots=True)
class Result:
    check: str
    scope: str
    status: str  # pass | warn | fail
    observed: float  # unexpected rows
    expected: float  # rows checked
    detail: str


def _close(column: str, check: str, frame: str) -> Check:
    return Check(
        check, frame, "ExpectColumnValuesToBeBetween", {"column": column, "min_value": 0, "max_value": TOLERANCE}
    )


def expectations() -> list[Check]:
    """The suites, one per frame. Pure data: tests and the docs read the same list."""
    unique = "ExpectColumnValuesToBeUnique"
    in_set, regex, between = (
        "ExpectColumnValuesToBeInSet",
        "ExpectColumnValuesToMatchRegex",
        "ExpectColumnValuesToBeBetween",
    )
    pair = "ExpectColumnPairValuesToBeEqual"
    checks = [
        Check("enrichment_conservation", "staging_vs_silver", pair,
              {"column_A": "lines_staging", "column_B": "lines_silver"}),
        _close("cost_rel_diff", "enrichment_conservation", "staging_vs_silver"),
        _close("list_rel_diff", "enrichment_conservation", "staging_vs_silver"),
        Check("silver_gold_conservation", "silver_vs_gold", pair,
              {"column_A": "lines_silver", "column_B": "lines_gold"}),
        _close("usd_rel_diff", "silver_gold_conservation", "silver_vs_gold"),
        _close("list_rel_diff", "silver_gold_conservation", "silver_vs_gold"),
        _close("tokens_rel_diff", "silver_gold_conservation", "silver_vs_gold"),
        _close("rel_diff", "monthly_daily_conservation", "monthly_vs_daily"),
        _close("abs_residual", "drivers_exact", "spend_monthly"),
        Check("fx_coverage", "cost_line", "ExpectColumnValuesToNotBeNull", {"column": "cost_usd"}),
        Check("valid_values", "cost_line", in_set, {"column": "provider", "value_set": CHANNELS}),
        Check("valid_values", "cost_line", in_set, {"column": "attribution", "value_set": ATTRIBUTIONS}),
        Check("valid_values", "cost_line", in_set, {"column": "token_type", "value_set": TOKEN_TYPES}),
        Check("valid_values", "cost_line", regex, {"column": "currency", "regex": CURRENCY_RE}),
        Check("valid_values", "cost_line", regex, {"column": "team_env", "regex": TEAM_ENV_RE}),  # nulls allowed
        Check("valid_values", "cost_line", regex, {"column": "app_id", "regex": APP_ID_RE}),  # nulls allowed
        Check("valid_values", "usage_line", in_set, {"column": "provider", "value_set": CHANNELS}),
        Check("valid_values", "usage_line", in_set, {"column": "attribution", "value_set": ATTRIBUTIONS}),
        *(Check("valid_values", "usage_line", between, {"column": c, "min_value": 0}) for c in TOKEN_COLUMNS),
        Check("attribution_coverage", "attribution", between,
              {"column": "no_app_share", "max_value": ATTRIBUTION_WARN}, warn=True),
        Check("reconciliation", "reconciliation", in_set, {"column": "status", "value_set": ["match"]}, warn=True),
    ]  # fmt: skip
    for frame in ("cost_line", "usage_line"):
        checks.append(Check("line_id_unique", frame, unique, {"column": "line_id"}))
        checks.append(
            Check("unmapped_models", frame, in_set, {"column": "model_mapped", "value_set": [True]}, warn=True)
        )
    return checks


def validate(frames: dict[str, pd.DataFrame], checks: Iterable[Check] | None = None) -> list[Result]:
    """Run every expectation whose frame is present (an empty frame has nothing to check)."""
    os.environ.setdefault("GX_ANALYTICS_ENABLED", "false")
    import great_expectations as gx  # noqa: PLC0415 - heavy; only the medallion refresh needs it
    import great_expectations.expectations as gxe  # noqa: PLC0415
    from great_expectations.data_context.types.base import ProgressBarsConfig  # noqa: PLC0415

    checks = list(checks if checks is not None else expectations())
    ctx = gx.get_context(mode="ephemeral")
    ctx.variables.progress_bars = ProgressBarsConfig(globally=False)  # one log line per run, not per metric
    source = ctx.data_sources.add_pandas("helias")
    results: list[Result] = []
    for frame in dict.fromkeys(c.frame for c in checks):
        df = frames.get(frame)
        if df is None or df.empty:
            continue
        mine = [c for c in checks if c.frame == frame]
        suite = ctx.suites.add(gx.ExpectationSuite(name=frame))
        for i, c in enumerate(mine):
            suite.add_expectation(getattr(gxe, c.expectation)(**c.kwargs, meta={"i": i}))
        batch = source.add_dataframe_asset(frame).add_batch_definition_whole_dataframe(frame)
        definition = ctx.validation_definitions.add(gx.ValidationDefinition(name=frame, data=batch, suite=suite))
        has_scope = "scope" in df.columns
        fmt: dict[str, Any] = {"result_format": "COMPLETE" if has_scope else "SUMMARY"}
        if has_scope:
            fmt["unexpected_index_column_names"] = ["scope"]
        run = definition.run(batch_parameters={"dataframe": df}, result_format=fmt)
        for r in run.results:
            cfg = r.expectation_config
            if cfg is None or not cfg.meta:  # every expectation we add carries meta["i"]
                msg = f"{frame}: a result without its expectation"
                raise ValueError(msg)
            results.append(_result(mine[int(cfg.meta["i"])], bool(r.success), r.result, r.exception_info))
    return results


def _result(c: Check, success: bool, res: dict[str, Any], exc: dict[str, Any]) -> Result:
    column = c.kwargs.get("column") or f"{c.kwargs.get('column_A')}={c.kwargs.get('column_B')}"
    scope = f"{c.frame}.{column}"
    if exc.get("raised_exception"):
        return Result(c.name, scope, "fail", 0, 0, f"error: {exc.get('exception_message')}")
    bad, n = float(res.get("unexpected_count") or 0), float(res.get("element_count") or 0)
    status = "pass" if success else ("warn" if c.warn else "fail")
    rule = c.expectation.removeprefix("Expect")
    detail = f"{rule}: {bad:.0f} of {n:.0f} unexpected"
    if not success:
        where = [i.get("scope") for i in res.get("unexpected_index_list") or [] if isinstance(i, dict)]
        sample = where or [str(v) for v in res.get("partial_unexpected_list") or []]
        if sample:
            detail += f" ({', '.join(dict.fromkeys(str(s) for s in sample[:5]))})"
    return Result(c.name, scope, status, bad, n, detail)


# --- frames ---------------------------------------------------------------------------


def _num(v: str | None) -> float:
    return float(v) if v not in (None, "") else 0.0


def _rel(a: float, b: float) -> float:
    return abs(a - b) / max(1.0, abs(a), abs(b))


def _frames(
    months: list[date], *, present: set[str], athena: Athena, fill: Callable, sql: Callable
) -> dict[str, pd.DataFrame]:
    import pandas as pd  # noqa: PLC0415 - comes with Great Expectations

    s, g = f"{CATALOG}.{lake.SILVER}", f"{CATALOG}.{lake.GOLD}"
    in_months = ", ".join(f"DATE '{m.isoformat()}'" for m in months)
    frames: dict[str, pd.DataFrame] = {}

    # Staging vs silver, per source and month.
    parts = []
    for src in (s for s in SILVER_SOURCES if s.table in present):
        stem, target = src.silver  # ty: ignore[not-iterable]
        stg = fill(sql(f"silver/{stem}"), months)
        if target == "cost_line":
            measure, listed = "sum(cost)", "sum(list_cost)"
        else:
            measure, listed = "sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens)", "0e0"
        parts.append(f"""
SELECT '{src.table}' AS source, m, max(n1), max(n2), max(c1), max(c2), max(l1), max(l2) FROM (
    SELECT m, n1, CAST(NULL AS bigint) n2, c1, CAST(NULL AS double) c2, l1, CAST(NULL AS double) l2 FROM (
        SELECT CAST(date_trunc('month', usage_date) AS date) m, count(*) n1, CAST({measure} AS double) c1,
               CAST({listed} AS double) l1
        FROM ({stg}) WHERE CAST(date_trunc('month', usage_date) AS date) IN ({in_months}) GROUP BY 1)
    UNION ALL
    SELECT m, CAST(NULL AS bigint), n2, CAST(NULL AS double), c2, CAST(NULL AS double), l2 FROM (
        SELECT usage_month m, count(*) n2, CAST({measure} AS double) c2, CAST({listed} AS double) l2
        FROM {s}.{target} WHERE bronze_table = '{src.table}' AND usage_month IN ({in_months}) GROUP BY 1)
) GROUP BY 1, 2""")  # noqa: S608 - constants only
    if parts:
        rows = athena("\nUNION ALL\n".join(parts))[1:]
        frames["staging_vs_silver"] = pd.DataFrame(
            [
                {
                    "scope": f"{src}:{m}",
                    "lines_staging": int(_num(n1)),
                    "lines_silver": int(_num(n2)),
                    "cost_rel_diff": _rel(_num(c1), _num(c2)),
                    "list_rel_diff": _rel(_num(l1), _num(l2)),
                }
                for src, m, n1, n2, c1, c2, l1, l2 in rows
            ]
        )

    # Silver vs gold, per month.
    q = f"""
WITH sc AS (SELECT usage_month m, sum(cost_usd) usd, sum(list_cost_usd) lusd, count(*) n
            FROM {s}.cost_line WHERE usage_month IN ({in_months}) GROUP BY 1),
     gs AS (SELECT usage_month m, sum(cost_usd) usd, sum(list_cost_usd) lusd, sum(line_count) n
            FROM {g}.spend_daily WHERE usage_month IN ({in_months}) GROUP BY 1),
     su AS (SELECT usage_month m, sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens) t
            FROM {s}.usage_line WHERE usage_month IN ({in_months}) GROUP BY 1),
     gu AS (SELECT usage_month m, sum(total_tokens) t
            FROM {g}.usage_daily WHERE usage_month IN ({in_months}) GROUP BY 1),
     sm AS (SELECT usage_month m, sum(spend_usd) s FROM {g}.spend_monthly WHERE usage_month IN ({in_months}) GROUP BY 1)
SELECT coalesce(sc.m, gs.m, su.m, gu.m, sm.m), sc.usd, gs.usd, sc.lusd, gs.lusd, sc.n, gs.n, su.t, gu.t, sm.s
FROM sc FULL JOIN gs ON gs.m = sc.m
FULL JOIN su ON su.m = coalesce(sc.m, gs.m)
FULL JOIN gu ON gu.m = coalesce(sc.m, gs.m, su.m)
FULL JOIN sm ON sm.m = coalesce(sc.m, gs.m, su.m, gu.m)"""  # noqa: S608
    rows = athena(q)[1:]
    frames["silver_vs_gold"] = pd.DataFrame(
        [
            {
                "scope": str(m),
                "lines_silver": int(_num(n1)),
                "lines_gold": int(_num(n2)),
                "usd_rel_diff": _rel(_num(u1), _num(u2)),
                "list_rel_diff": _rel(_num(l1), _num(l2)),
                "tokens_rel_diff": _rel(_num(t1), _num(t2)),
            }
            for m, u1, u2, l1, l2, n1, n2, t1, t2, _ in rows
        ]
    )
    frames["monthly_vs_daily"] = pd.DataFrame(
        [{"scope": str(m), "rel_diff": _rel(_num(monthly), _num(u2))} for m, _, u2, *_, monthly in rows]
    )

    # Rows of the rebuilt months, straight from Iceberg.
    cat = lake.catalog()
    wanted = [m.isoformat() for m in months]

    def scan(ns: str, name: str, fields: tuple[str, ...]) -> pd.DataFrame:
        try:
            tbl = cat.load_table((ns, name))
        except NoSuchTableError:
            return pd.DataFrame(columns=list(fields))
        return tbl.scan(row_filter=In(term="usage_month", literals=set(wanted)), selected_fields=fields).to_pandas()

    cost = scan(
        lake.SILVER, "cost_line",
        ("line_id", "usage_month", "provider", "attribution", "token_type", "currency", "team_env", "app_id",
         "cost_usd", "model_mapped"),
    )  # fmt: skip
    frames["cost_line"] = cost
    frames["usage_line"] = scan(
        lake.SILVER, "usage_line", ("line_id", "provider", "attribution", "model_mapped", *TOKEN_COLUMNS)
    )
    if not cost.empty:
        no_app = cost["cost_usd"].where(cost["attribution"].isin(["team-scope", "unattributed"]), 0.0)
        by_month = cost.assign(no_app=no_app).groupby("usage_month")[["no_app", "cost_usd"]].sum().reset_index()
        frames["attribution"] = pd.DataFrame(
            {
                "scope": by_month["usage_month"].astype(str),
                "no_app_share": (by_month["no_app"] / by_month["cost_usd"].where(by_month["cost_usd"] != 0)).fillna(
                    0.0
                ),
            }
        )
    monthly = scan(
        lake.GOLD, "spend_monthly",
        ("grain_key", "usage_month", "spend_usd", "prev_spend_usd", "volume_usd", "price_usd", "new_usd",
         "stopped_usd", "other_usd"),
    )  # fmt: skip
    if not monthly.empty:
        effects = monthly[["volume_usd", "price_usd", "new_usd", "stopped_usd", "other_usd"]].sum(axis=1)
        residual = (monthly["spend_usd"] - monthly["prev_spend_usd"] - effects).abs()
        frames["spend_monthly"] = pd.DataFrame(
            {"scope": monthly["usage_month"].astype(str) + ":" + monthly["grain_key"].str[:8], "abs_residual": residual}
        )
    recon = scan(lake.GOLD, "reconciliation_daily", ("usage_date", "channel", "model", "status"))
    if not recon.empty:
        settled = recon[recon["status"] != "provisional"]
        frames["reconciliation"] = pd.DataFrame(
            {
                "scope": settled["usage_date"].astype(str)
                + ":"
                + settled["channel"]
                + ":"
                + settled["model"].fillna(""),
                "status": settled["status"],
            }
        )
    return frames


def run(
    months: list[date], *, present: set[str], athena: Athena, fill: Callable, sql: Callable, silver_sql: Callable
) -> list[str]:
    """present: bronze tables that exist (a source with no data yet has nothing to check)."""
    del silver_sql  # kept for the medallion's call signature
    results = validate(_frames(months, present=present, athena=athena, fill=fill, sql=sql))
    _record(results)
    return [f"{r.check} {r.scope}: {r.detail}" for r in results if r.status == "fail"]


def _record(results: list[Result]) -> None:
    run_id, at = uuid.uuid4().hex, lake.now()
    rows = [
        {
            "run_id": run_id,
            "run_at": at,
            "check_name": r.check,
            "scope": r.scope,
            "status": r.status,
            "observed": r.observed,
            "expected": r.expected,
            "detail": r.detail,
        }
        for r in results
    ]
    cat = lake.catalog()
    try:
        table = cat.load_table((lake.GOLD, "dq_results"))
    except NoSuchTableError:
        table = cat.create_table(
            (lake.GOLD, "dq_results"), schema=contracts.DQ_RESULTS, properties=lake.TABLE_PROPERTIES
        )
    if rows:
        table.append(pa.Table.from_pylist(rows, schema=contracts.DQ_RESULTS))
    boto3.client("cloudwatch").put_metric_data(
        Namespace=NAMESPACE,
        MetricData=[
            {"MetricName": "DQFailures", "Value": sum(r["status"] == "fail" for r in rows), "Unit": "Count"},
            {"MetricName": "DQWarnings", "Value": sum(r["status"] == "warn" for r in rows), "Unit": "Count"},
        ],
    )
