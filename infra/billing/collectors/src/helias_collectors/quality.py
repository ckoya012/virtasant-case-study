"""Data-quality checks after every refresh that wrote gold, on the months it rebuilt.

    enrichment_conservation  per source and month: lines, billed and list cost of the staging
                             query (before attribution) = silver. Catches join fan-out and
                             dropped lines.                                              fail
    silver_gold_conservation per month: silver = gold (spend: USD, list USD, lines;
                             usage: tokens)                                              fail
    line_id_unique           silver line ids are unique                                 fail
    fx_coverage              no silver line without a USD rate                          fail
    unmapped_models          models the catalog (registry/models.yaml) doesn't know     warn
    attribution_coverage     share of spend with no app (team-scope or unattributed)    warn > 10%
    drivers_exact            spend_monthly: volume + price + new + stopped + other = change  fail
    monthly_daily_conservation  spend_monthly totals = spend_daily totals                 fail
    reconciliation           settled days where the usage API and billing API disagree  warn

Results append to gold.dq_results (one run_id per refresh) and go to CloudWatch as
Helias/Billing DQFailures and DQWarnings (alarmed). Returns the failure messages.
"""

import uuid
from collections.abc import Callable
from typing import TYPE_CHECKING, Final

import boto3
import pyarrow as pa
from pyiceberg.exceptions import NoSuchTableError

from helias_collectors import contracts, lake
from helias_collectors.sources import SILVER_SOURCES

if TYPE_CHECKING:
    from datetime import date

CATALOG: Final = '"s3tablescatalog/helias-billing"'
ATTRIBUTION_WARN: Final = 0.10
NAMESPACE: Final = "Helias/Billing"

type Athena = Callable[[str], list[list[str | None]]]


def _num(v: str | None) -> float:
    return float(v) if v not in (None, "") else 0.0


def _close(a: float, b: float) -> bool:
    return abs(a - b) <= 1e-9 * max(1.0, abs(a), abs(b))


def run(
    months: list[date], *, present: set[str], athena: Athena, fill: Callable, sql: Callable, silver_sql: Callable
) -> list[str]:
    """present: bronze tables that exist (a source with no data yet has nothing to check)."""
    s, g = f"{CATALOG}.silver", f"{CATALOG}.gold"
    in_months = ", ".join(f"DATE '{m.isoformat()}'" for m in months)
    results: list[tuple[str, str, str, float, float, str]] = []  # check, scope, status, observed, expected, detail

    # 1. Staging vs silver, per source and month.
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
    for source, m, n1, n2, c1, c2, l1, l2 in athena("\nUNION ALL\n".join(parts))[1:]:
        ok = _num(n1) == _num(n2) and _close(_num(c1), _num(c2)) and _close(_num(l1), _num(l2))
        results.append(
            (
                "enrichment_conservation",
                f"{source}:{m}",
                "pass" if ok else "fail",
                _num(n2),
                _num(n1),
                f"lines {n1}->{n2}, cost {c1}->{c2}, list {l1}->{l2}",
            )
        )

    # 2. Silver vs gold, per month.
    q = f"""
WITH sc AS (SELECT usage_month m, sum(cost_usd) usd, sum(list_cost_usd) lusd, count(*) n
            FROM {s}.cost_line WHERE usage_month IN ({in_months}) GROUP BY 1),
     gs AS (SELECT usage_month m, sum(cost_usd) usd, sum(list_cost_usd) lusd, sum(line_count) n
            FROM {g}.spend_daily WHERE usage_month IN ({in_months}) GROUP BY 1),
     su AS (SELECT usage_month m, sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens) t
            FROM {s}.usage_line WHERE usage_month IN ({in_months}) GROUP BY 1),
     gu AS (SELECT usage_month m, sum(total_tokens) t
            FROM {g}.usage_daily WHERE usage_month IN ({in_months}) GROUP BY 1)
SELECT coalesce(sc.m, gs.m, su.m, gu.m), sc.usd, gs.usd, sc.lusd, gs.lusd, sc.n, gs.n, su.t, gu.t
FROM sc FULL JOIN gs ON gs.m = sc.m
FULL JOIN su ON su.m = coalesce(sc.m, gs.m)
FULL JOIN gu ON gu.m = coalesce(sc.m, gs.m, su.m)"""  # noqa: S608
    for m, u1, u2, l1, l2, n1, n2, t1, t2 in athena(q)[1:]:
        ok = all(_close(_num(x), _num(y)) for x, y in ((u1, u2), (l1, l2), (n1, n2), (t1, t2)))
        results.append(
            (
                "silver_gold_conservation",
                str(m),
                "pass" if ok else "fail",
                _num(u2),
                _num(u1),
                f"usd {u1}->{u2}, list {l1}->{l2}, lines {n1}->{n2}, tokens {t1}->{t2}",
            )
        )

    # 3. Silver line checks, per month.
    q = f"""
SELECT usage_month, 'cost_line', count(*), count(DISTINCT line_id), count_if(cost_usd IS NULL),
       count(DISTINCT CASE WHEN NOT model_mapped THEN model END),
       sum(CASE WHEN attribution IN ('team-scope', 'unattributed') THEN cost_usd ELSE 0e0 END), sum(cost_usd)
FROM {s}.cost_line WHERE usage_month IN ({in_months}) GROUP BY 1
UNION ALL
SELECT usage_month, 'usage_line', count(*), count(DISTINCT line_id), 0,
       count(DISTINCT CASE WHEN NOT model_mapped THEN model END), 0e0, 0e0
FROM {s}.usage_line WHERE usage_month IN ({in_months}) GROUP BY 1"""  # noqa: S608
    for m, table, n, distinct, no_fx, unmapped, no_app, total in athena(q)[1:]:
        scope = f"{table}:{m}"
        results.append(("line_id_unique", scope, "pass" if n == distinct else "fail", _num(distinct), _num(n), ""))
        if table == "cost_line":
            results.append(
                (
                    "fx_coverage",
                    scope,
                    "pass" if _num(no_fx) == 0 else "fail",
                    _num(no_fx),
                    0,
                    "lines without a USD rate",
                )
            )
            share = _num(no_app) / _num(total) if _num(total) else 0.0
            results.append(
                (
                    "attribution_coverage",
                    scope,
                    "warn" if share > ATTRIBUTION_WARN else "pass",
                    share,
                    ATTRIBUTION_WARN,
                    f"{share:.1%} of spend has no app",
                )
            )
        results.append(
            (
                "unmapped_models",
                scope,
                "warn" if _num(unmapped) else "pass",
                _num(unmapped),
                0,
                "models missing from registry/models.yaml",
            )
        )

    # 4. Month over month: the decomposition is exact, and monthly totals equal the daily ones.
    q = f"""
WITH sm AS (SELECT usage_month m, sum(spend_usd) s, max(abs(spend_usd - prev_spend_usd
            - (volume_usd + price_usd + new_usd + stopped_usd + other_usd))) err
            FROM {g}.spend_monthly WHERE usage_month IN ({in_months}) GROUP BY 1),
     sd AS (SELECT usage_month m, sum(cost_usd) s FROM {g}.spend_daily WHERE usage_month IN ({in_months}) GROUP BY 1)
SELECT coalesce(sm.m, sd.m), sm.s, sd.s, sm.err FROM sm FULL JOIN sd ON sd.m = sm.m"""  # noqa: S608
    for m, monthly, daily, err in athena(q)[1:]:
        results.append(
            (
                "drivers_exact",
                str(m),
                "pass" if _num(err) <= 1e-9 else "fail",
                _num(err),
                0,
                "volume + price + new + stopped + other = change, on every row",
            )
        )
        results.append(
            (
                "monthly_daily_conservation",
                str(m),
                "pass" if _close(_num(monthly), _num(daily)) else "fail",
                _num(monthly),
                _num(daily),
                f"monthly {monthly} vs daily {daily}",
            )
        )

    # 5. Reconciliation on settled days.
    q = f"""SELECT usage_month, count_if(status = 'mismatch'), count_if(status IN ('billing_only', 'usage_only'))
FROM {g}.reconciliation_daily WHERE usage_month IN ({in_months}) GROUP BY 1"""  # noqa: S608
    for m, mismatch, one_sided in athena(q)[1:]:
        bad = _num(mismatch) + _num(one_sided)
        results.append(
            (
                "reconciliation",
                str(m),
                "warn" if bad else "pass",
                bad,
                0,
                f"{mismatch} mismatches, {one_sided} one-sided",
            )
        )

    _record(results)
    return [f"{c} {scope}: {detail}" for c, scope, status, _, _, detail in results if status == "fail"]


def _record(results: list[tuple[str, str, str, float, float, str]]) -> None:
    run_id, at = uuid.uuid4().hex, lake.now()
    rows = [
        {
            "run_id": run_id,
            "run_at": at,
            "check_name": c,
            "scope": sc,
            "status": st,
            "observed": o,
            "expected": e,
            "detail": d,
        }
        for c, sc, st, o, e, d in results
    ]
    cat = lake.catalog()
    try:
        table = cat.load_table(("gold", "dq_results"))
    except NoSuchTableError:
        table = cat.create_table(("gold", "dq_results"), schema=contracts.DQ_RESULTS, properties=lake.TABLE_PROPERTIES)
    if rows:
        table.append(pa.Table.from_pylist(rows, schema=contracts.DQ_RESULTS))
    boto3.client("cloudwatch").put_metric_data(
        Namespace=NAMESPACE,
        MetricData=[
            {"MetricName": "DQFailures", "Value": sum(r["status"] == "fail" for r in rows), "Unit": "Count"},
            {"MetricName": "DQWarnings", "Value": sum(r["status"] == "warn" for r in rows), "Unit": "Count"},
        ],
    )
