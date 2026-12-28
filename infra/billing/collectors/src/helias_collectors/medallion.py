"""Medallion refresh: bronze -> silver -> gold, incremental by month, every 5 minutes.

    landing   S3: provider originals, untouched                            (collectors)
    bronze    Iceberg, partitioned by month: typed 1:1 with each provider  (collectors)
              + registry_snapshots: every version of the reference data    (history.py)
    silver    dim_* (dated, see history.py), fx_daily, and the conformed lines:
                cost_line   one row per billed line, attributed as of its usage day
                usage_line  one row per usage-API line, same attribution
    gold      spend_daily, usage_daily, model_unit_cost_daily, budget_monthly,
              reconciliation_daily (+ dq_results, pipeline_health)
    Contracts (columns, types, partitioning): contracts.py. Sources: sources.py.

What gets rebuilt, per run, is exactly what changed:
    - a source's months whose bronze partitions changed since the last processed snapshot
      (from Iceberg commit metadata: late corrections to old months are caught; changes.py)
    - every source's months from the earliest day the dated dimensions now map differently
    - months whose FX rates changed, and the current month when the day rolls over
      (carried-forward rates and budget forecasts depend on today)
    - everything, when the SQL, rules or contracts changed (one consistent logic for all months)
    - {"rebuild": {"months": ["2026-11"], "sources": ["openai_costs"]}} or {"full": true}: explicit
Every write is atomic: Athena UNLOADs Parquet; PyIceberg replaces the affected partitions
(and, in silver, only that source's rows) in one snapshot. History is never rewritten
silently: only new data or a new dated fact changes a month.
"""

import logging
import os
import time
import uuid
from datetime import UTC, date, datetime
from importlib import resources
from typing import TYPE_CHECKING, Any, Final

import boto3
import pyarrow as pa
import pyarrow.parquet as pq
from pyarrow import fs
from pyiceberg.exceptions import NoSuchTableError
from pyiceberg.expressions import AlwaysTrue, And, BooleanExpression, EqualTo, In

from helias_collectors import changes, closing, contracts, history, lake, quality, state
from helias_collectors.sources import SILVER_SOURCES, Source

if TYPE_CHECKING:
    from pyiceberg.table import Table

log = logging.getLogger(__name__)

WORKGROUP: Final = os.environ.get("ATHENA_WORKGROUP", "helias-billing")
RESULTS_BUCKET: Final = os.environ.get("ATHENA_RESULTS_BUCKET", "")
HISTORY_START: Final = date.fromisoformat(os.environ.get("HISTORY_START", "2026-01-01"))
BRONZE: Final = lake.NAMESPACE
SILVER: Final = lake.SILVER
GOLD: Final = lake.GOLD
CATALOG: Final = '"s3tablescatalog/helias-billing"'
STATE: Final = "medallion"

COST_CARRY: Final = (
    "charge_type", "token_type_raw", "usage_quantity", "usage_unit", "tokens", "cost", "list_cost", "currency",
    "invoice_month",
)  # fmt: skip
USAGE_CARRY: Final = ("input_tokens", "cached_input_tokens", "cache_write_tokens", "output_tokens", "requests")

type Json = dict[str, Any]

# --- shared conforming rules (SQL fragments; § is the input expression) ----------------

# Model key: drop routing prefixes (us., anthropic.), split CamelCase (NovaMicro), spaces and
# underscores to dashes, drop version dates (-2025-04-14, -20241022, -v1:0), lowercase. The
# model catalog (silver.dim_model, from registry/models.yaml) maps keys to canonical models;
# this normalisation is the fallback for models the catalog doesn't know yet (model_mapped).
MODEL_KEY_SQL: Final = (
    "lower(regexp_replace(regexp_replace(regexp_replace(regexp_replace(trim(§),"
    " '(?i)^((us|eu|apac|global)\\.)?(anthropic|amazon|meta|mistral|cohere|ai21|openai|google)\\.', ''),"
    " '([a-z0-9])([A-Z])', '$1-$2'), '[ _]+', '-'),"
    " '(?i)-([0-9]{4}-[0-9]{2}-[0-9]{2}|[0-9]{8}|v[0-9]+(:[0-9]+)?)$', ''))"
)
VENDOR_SQL: Final = """CASE
    WHEN regexp_like(§, '^(gpt|o[1-9]|chatgpt|text-embedding|whisper|tts|dall-e|davinci|babbage|codex)') THEN 'openai'
    WHEN regexp_like(§, '^claude') THEN 'anthropic'
    WHEN regexp_like(§, '^(gemini|gemma|imagen|veo|text-bison|chat-bison)') THEN 'google'
    WHEN regexp_like(§, '^(nova|titan)') THEN 'amazon'
    WHEN regexp_like(§, '^llama') THEN 'meta'
    WHEN regexp_like(§, '^(mistral|mixtral|pixtral)') THEN 'mistral'
    ELSE 'other'
END"""
# Token type from a provider's own billing name, first match wins. Azure shortens its meter names
# (inp, inpt, in; outp, opt, out; cd, cchd; cd wr), Google writes "Caching". Cache storage is billed
# by the hour, so it isn't a token type.
TOKEN_TYPE_RULES: Final = (
    (r"(?i)storage", "other"),
    (r"(?i)cache.?(write|creation)|\bcd ?wr", "cache_write"),
    (r"(?i)cach|\bc{1,3}(h|he)?d\b", "cached_input"),
    (r"(?i)outp|\bout\b|\bopt\b|completion", "output"),
    (r"(?i)input|inpt?\b|\bin\b|prompt|total|embedding", "input"),
)
TOKEN_TYPE_SQL: Final = "\n".join([
    "CASE",
    "    WHEN § IS NULL THEN 'other'",
    "    WHEN § = 'mixed' THEN 'mixed'",
    *(f"    WHEN regexp_like(§, '{pattern}') THEN '{kind}'" for pattern, kind in TOKEN_TYPE_RULES),
    "    ELSE 'other'",
    "END",
])  # fmt: skip


def _valid(alias: str, day: str) -> str:
    """A dated dimension row in force on `day`."""
    return f"{day} >= {alias}.valid_from AND ({alias}.valid_to IS NULL OR {day} < {alias}.valid_to)"


def _sql(path: str) -> str:
    return resources.files("helias_collectors").joinpath(f"sql/{path}.sql").read_text()


def _months_sql(months: list[date]) -> str:
    return ", ".join(f"DATE '{m.isoformat()}'" for m in months)


def _next_month(m: date) -> date:
    return m.replace(year=m.year + 1, month=1) if m.month == 12 else m.replace(month=m.month + 1)


def _fill(sql: str, months: list[date]) -> str:
    return (
        sql.replace("__BRONZE__", f"{CATALOG}.{BRONZE}")
        .replace("__SILVER__", f"{CATALOG}.{SILVER}")
        .replace("__GOLD__", f"{CATALOG}.{GOLD}")
        .replace("__FROM__", min(months).isoformat() if months else HISTORY_START.isoformat())
        .replace("__TO__", _next_month(max(months)).isoformat() if months else HISTORY_START.isoformat())
        .replace("__MONTHS__", _months_sql(months) or "DATE '1970-01-01'")
    )


def _enrich(stg: str, carry: tuple[str, ...]) -> str:
    """Attribute a staging query as of each line's usage day and conform its model."""
    s = f"{CATALOG}.{SILVER}"
    carried = ",\n    ".join(f"r.{c}" for c in carry)
    model_key = MODEL_KEY_SQL.replace("§", "a.model_raw")
    return f"""
WITH stg AS (
{stg}
),
attributed AS (
    SELECT
        s.*,
        coalesce(k.app_id, s.tag_app_id, rs.app_id, sc.app_id) AS app_id_,
        CASE
            WHEN k.app_id IS NOT NULL THEN 'api-key'
            WHEN s.tag_app_id IS NOT NULL THEN s.tag_source
            WHEN rs.app_id IS NOT NULL THEN 'resource-id'
            WHEN sc.app_id IS NOT NULL THEN 'app-project'
            WHEN sc.team_env IS NOT NULL THEN 'team-scope'
            ELSE 'unattributed'
        END AS attribution,
        k.key_name,
        k.short_name AS key_short_name,
        k.team AS key_team,
        k.cost_center AS key_cost_center,
        k.valid_to AS key_valid_to,
        coalesce(k.env, s.tag_env, rte.env, ste.env) AS env_,
        coalesce(rte.team, ste.team) AS scope_team
    FROM stg AS s
    LEFT JOIN {s}.dim_key AS k ON k.provider = s.provider AND k.key_id = s.key_id
    LEFT JOIN {s}.dim_scope AS sc
        ON sc.platform = s.platform AND sc.scope_id = s.scope_id AND {_valid("sc", "s.usage_date")}
    LEFT JOIN {s}.dim_team_env AS ste ON ste.team_env = sc.team_env AND {_valid("ste", "s.usage_date")}
    -- The app's own resource (Bedrock application inference profile, Foundry resource).
    LEFT JOIN {s}.dim_scope AS rs
        ON rs.platform = s.platform AND rs.scope_id = s.resource_id AND {_valid("rs", "s.usage_date")}
    LEFT JOIN {s}.dim_team_env AS rte ON rte.team_env = rs.team_env AND {_valid("rte", "s.usage_date")}
),
resolved AS (
    SELECT
        a.*,
        coalesce(ap.short_name, a.key_short_name) AS app_short_name,
        coalesce(a.key_team, ap.team, a.scope_team) AS team_,
        coalesce(a.key_cost_center, ap.cost_center) AS app_cost_center,
        {model_key} AS model_key
    FROM attributed AS a
    LEFT JOIN {s}.dim_app AS ap ON ap.app_id = a.app_id_ AND {_valid("ap", "a.usage_date")}
)
SELECT
    to_hex(md5(to_utf8(r.bronze_table || '|' || coalesce(r.source_line_id, '')))) AS line_id,
    r.usage_date,
    CAST(date_trunc('month', r.usage_date) AS date) AS usage_month,
    r.provider,
    r.platform,
    r.scope_id,
    r.key_id,
    r.resource_id,
    -- A retired app's team env may have left the registry: keep its key's team and env.
    coalesce(te.team_env, r.team_ || '--' || r.env_) AS team_env,
    r.team_ AS team,
    te.department,
    te.sub_department,
    coalesce(r.app_cost_center, te.cost_center) AS cost_center,
    r.env_ AS env,
    r.app_id_ AS app_id,
    r.app_short_name,
    r.key_name,
    coalesce(r.key_valid_to IS NOT NULL AND r.key_valid_to <> '' AND r.usage_date > CAST(r.key_valid_to AS date), false)
        AS key_retired,
    r.model_raw,
    coalesce(m.model, r.model_key) AS model,
    coalesce(m.vendor, {VENDOR_SQL.replace("§", "r.model_key")}) AS model_vendor,
    m.family AS model_family,
    m.model IS NOT NULL AS model_mapped,
    r.attribution,
    r.bronze_table,
    r.bronze_row_key,
    r.bronze_source,
    {carried}
FROM resolved AS r
LEFT JOIN {s}.dim_team_env AS te ON te.team_env = r.team_ || '--' || r.env_ AND {_valid("te", "r.usage_date")}
LEFT JOIN {s}.dim_model AS m ON m.alias = r.model_key
"""  # noqa: S608 - module constants and SQL files shipped in this package only


def silver_sql(stem: str, months: list[date]) -> str:
    """The silver rows of one source for the given months."""
    stg = _fill(_sql(f"silver/{stem}"), months)
    where = f"WHERE usage_month IN ({_months_sql(months) or "DATE '1970-01-01'"})"
    if stem.startswith("usage_"):
        return f"SELECT * FROM ({_enrich(stg, USAGE_CARRY)}) {where}"  # noqa: S608 - constants only
    fx = f"{CATALOG}.{SILVER}.fx_daily"
    return f"""
SELECT
    e.line_id, e.usage_date, e.usage_month, e.invoice_month,
    e.provider, e.platform, e.scope_id, e.key_id, e.resource_id,
    e.team_env, e.team, e.department, e.sub_department, e.cost_center, e.env,
    e.app_id, e.app_short_name, e.key_name, e.key_retired,
    e.model_raw, e.model, e.model_vendor, e.model_family, e.model_mapped, e.attribution,
    e.charge_type, e.token_type_raw, {TOKEN_TYPE_SQL.replace("§", "e.token_type_raw")} AS token_type,
    e.usage_quantity, e.usage_unit, e.tokens, e.cost, e.list_cost, e.currency,
    fx.units_per_usd,
    fx.published_date AS fx_rate_date,
    e.cost / fx.units_per_usd AS cost_usd,
    -- List price (before discounts, credits, free tiers): billed cost is the number of record.
    e.list_cost / fx.units_per_usd AS list_cost_usd,
    e.bronze_table, e.bronze_row_key, e.bronze_source
FROM ({_enrich(stg, COST_CARRY)}) AS e
LEFT JOIN {fx} AS fx ON fx.currency = e.currency AND fx.rate_date = e.usage_date
{where}
"""  # noqa: S608 - constants only


def code_digest() -> str:
    """Changes when any SQL, rule or contract changes: everything is rebuilt then."""
    probe = [date(2000, 1, 1)]
    return state.digest(
        [silver_sql(s.silver[0], probe) for s in SILVER_SOURCES if s.silver]
        + [_sql("silver/fx_daily")]
        + [_sql(f"gold/{g}") for g in contracts.GOLD]
        + [str(contracts.SILVER), str(contracts.GOLD)]
    )


# --- Athena + atomic Iceberg writes -------------------------------------------------


def athena(sql: str) -> list[list[str | None]]:
    """Run one statement in the workgroup; rows (header first). Raises with Athena's reason."""
    client = boto3.client("athena")
    qid = client.start_query_execution(QueryString=sql, WorkGroup=WORKGROUP)["QueryExecutionId"]
    wait = 0.3
    while True:
        status = client.get_query_execution(QueryExecutionId=qid)["QueryExecution"]["Status"]
        if status["State"] in {"SUCCEEDED", "FAILED", "CANCELLED"}:
            break
        time.sleep(wait)
        wait = min(wait * 1.5, 2)
    if status["State"] != "SUCCEEDED":
        raise RuntimeError(f"Athena {status['State']}: {status.get('StateChangeReason')}")
    rows: list[list[str | None]] = []
    for page in client.get_paginator("get_query_results").paginate(QueryExecutionId=qid):
        rows += [[c.get("VarCharValue") for c in r["Data"]] for r in page["ResultSet"]["Rows"]]
    return rows


def unload(sql: str) -> pa.Table | None:
    """The query's result as Arrow, via Athena UNLOAD to Parquet (typed, unlike CSV results)."""
    prefix = f"unload/{datetime.now(UTC):%Y/%m/%d}/{uuid.uuid4().hex}/"
    athena(f"UNLOAD ({sql}) TO 's3://{RESULTS_BUCKET}/{prefix}' WITH (format = 'PARQUET', compression = 'ZSTD')")
    s3 = boto3.client("s3")
    keys = [
        o["Key"]
        for page in s3.get_paginator("list_objects_v2").paginate(Bucket=RESULTS_BUCKET, Prefix=prefix)
        for o in page.get("Contents", [])
        if o["Size"] > 0
    ]
    if not keys:
        return None
    s3fs = fs.S3FileSystem(region=lake.REGION)
    return pa.concat_tables(
        [pq.read_table(f"{RESULTS_BUCKET}/{k}", filesystem=s3fs) for k in keys], promote_options="permissive"
    )


def _load(namespace: str, name: str) -> Table | None:
    try:
        return lake.catalog().load_table((namespace, name))
    except NoSuchTableError:
        return None


def _contract(namespace: str, name: str) -> pa.Schema:
    return (contracts.SILVER if namespace == SILVER else contracts.GOLD)[name]


def table_for(namespace: str, name: str) -> Table:
    """The table, created from its contract (and partitioned by usage_month) on first use."""
    schema = _contract(namespace, name)
    table = _load(namespace, name)
    if table is None:
        cat = lake.catalog()
        cat.create_namespace_if_not_exists(namespace)
        table = cat.create_table((namespace, name), schema=schema, properties=lake.TABLE_PROPERTIES)
        if name in contracts.MONTHLY:
            with table.update_spec() as spec:
                spec.add_identity("usage_month")
    else:
        with table.update_schema() as update:
            update.union_by_name(schema)  # the contract gained a column
    return table


def materialize(namespace: str, name: str, sql: str, where: BooleanExpression) -> int:
    """Replace the rows of namespace.name matching `where` with the query's result, in one
    snapshot, after casting it to the table's contract."""
    schema = _contract(namespace, name)
    data = unload(sql)
    body = schema.remove(schema.get_field_index("_processed_at"))
    conformed = contracts.conform(data, schema, name) if data is not None else body.empty_table()
    stamped = conformed.append_column("_processed_at", pa.array([lake.now()] * conformed.num_rows, contracts.TS))
    table_for(namespace, name).overwrite(stamped, overwrite_filter=where)
    return stamped.num_rows


def _in_months(months: list[date]) -> BooleanExpression:
    return In(term="usage_month", literals={m.isoformat() for m in months})


# --- orchestration ------------------------------------------------------------------


def month_range(start: date, end: date) -> list[date]:
    out, m = [], start.replace(day=1)
    while m <= end:
        out.append(m)
        m = _next_month(m)
    return out


def _bronze(source: Source) -> Table | None:
    return _load(BRONZE, source.table)


def _partition(source: Source) -> tuple[str, str]:
    transform, column = source.partition
    return (f"{column}_month" if transform == "month" else column), transform


def refresh(*, full: bool = False, rebuild: Json | None = None) -> int:
    """Bring silver and gold up to date. Returns the number of tables written."""
    today = datetime.now(UTC).date()
    all_months = month_range(HISTORY_START, today)
    previous: Json = {} if full else state.load(STATE)
    code = code_digest()
    everything = full or previous.get("code") != code
    explicit = {date.fromisoformat(f"{m[:7]}-01") for m in (rebuild or {}).get("months", [])}
    explicit_sources = set((rebuild or {}).get("sources", []))
    if everything:
        log.info("rebuilding all months: %s", "full requested" if full else "SQL, rules or contracts changed")

    dims = history.refresh_dims(today)
    shared: set[date] = set()  # months every source must rebuild
    if dims.affected_from is not None:
        shared |= {m for m in all_months if m >= dims.affected_from.replace(day=1)}

    fx_table = _load(BRONZE, "fx_rates")
    fx_current = fx_table.current_snapshot() if fx_table is not None else None
    if fx_table is None or fx_current is None:
        return 0  # no FX yet (collect-fx runs hourly): nothing can be converted
    fx_snap = fx_current.snapshot_id
    written = 0
    fx_months = changes.changed_months(fx_table, previous.get("fx_snapshot"), "rate_date_month", "month")
    new_day = previous.get("day") != today.isoformat()
    if everything or new_day or fx_months != set():
        materialize(SILVER, "fx_daily", _fill(_sql("silver/fx_daily"), all_months), AlwaysTrue())
        written += 1
        shared |= set(all_months) if fx_months is None else {m for m in fx_months if m in all_months}
        if new_day:
            shared.add(today.replace(day=1))

    done: dict[str, int] = dict(previous.get("sources", {}))
    present: set[str] = set()
    gold_months: set[date] = set()
    failures: list[str] = []
    for source in SILVER_SOURCES:
        stem, target = source.silver  # ty: ignore[not-iterable]
        table = _bronze(source)
        current = table.current_snapshot() if table is not None else None
        if table is None or current is None:
            continue
        present.add(source.table)
        snap = current.snapshot_id
        if everything:
            months = set(all_months)
        else:
            field, transform = _partition(source)
            changed = changes.changed_months(table, done.get(source.table), field, transform)
            months = set(all_months) if changed is None else changed | shared
            if not explicit_sources or source.table in explicit_sources:
                months |= explicit
        months = {m for m in months if m in all_months}
        if not months:
            done[source.table] = snap
            continue
        ordered = sorted(months)
        where = And(_in_months(ordered), EqualTo(term="bronze_table", literal=source.table))  # ty: ignore[missing-argument]
        try:
            materialize(SILVER, target, silver_sql(stem, ordered), where)
        except Exception as err:
            log.exception("silver.%s from bronze.%s failed", target, source.table)
            failures.append(f"{source.table}: {err}")
            continue
        done[source.table] = snap
        gold_months |= months
        written += 1

    if new_day:
        gold_months.add(today.replace(day=1))  # forecasts and "current" attribution move with the date
    if everything:
        gold_months = set(all_months)
    # spend_monthly compares each month with the one before: a changed month changes the next one too.
    gold_months |= {_next_month(m) for m in gold_months if _next_month(m) in all_months}
    gold_failed = False
    if gold_months:
        ordered = sorted(gold_months)
        for name in contracts.GOLD:
            try:
                materialize(GOLD, name, _fill(_sql(f"gold/{name}"), ordered), _in_months(ordered))
                written += 1
            except Exception as err:
                log.exception("gold.%s failed", name)
                failures.append(f"gold.{name}: {err}")
                gold_failed = True
        if not gold_failed:
            failures += quality.run(
                ordered, present=present, athena=athena, fill=_fill, sql=_sql, silver_sql=silver_sql
            )
            closing.run(athena, ordered, today)  # freeze settled months, log restatements of closed ones

    state.save(STATE, {
        # A failed gold table must rebuild next run: forget the code digest so everything does.
        "code": None if gold_failed else code,
        "sources": done, "fx_snapshot": fx_snap, "day": today.isoformat(),
        "at": lake.now().isoformat(), "failures": failures, "months": sorted(m.isoformat() for m in gold_months),
    })  # fmt: skip
    if failures:
        raise RuntimeError(f"medallion: {len(failures)} failed: {failures}")
    return written
