"""Medallion refresh: bronze -> silver -> gold, every 5 minutes, only when something changed.

    landing   S3: provider originals, untouched                     (collectors)
    bronze    Iceberg: typed 1:1 with each provider + lineage       (collectors)
    silver    Iceberg: conformed lines across providers             (this module)
                dim_team_env, dim_app, dim_scope, dim_key   reference data (Pulumi -> _dims JSON)
                fx_daily     one rate per currency per day (carried over weekends), USD = 1
                cost_line    one row per billed line: attribution, canonical model and vendor,
                             token type, tokens, cost in major units and USD, retired-key flag
                usage_line   one row per usage-API line: tokens split uncached / cached /
                             cache write / output, requests, same attribution
    gold      Iceberg: business aggregates                          (this module)
                spend_daily, usage_daily, model_unit_cost_daily, budget_monthly,
                reconciliation_daily, pipeline_health

Every write is atomic: Athena UNLOADs the query result as Parquet, then PyIceberg replaces the
matching rows (window, and source for silver) in one snapshot, so readers never see a gap.

A silver source is rebuilt when its bronze snapshot changed; everything is rebuilt when the
dims, FX, SQL or the date changed (FX and budget forecasts depend on today). Gold follows any
silver change. A source whose SQL fails is reported and retried next run; the others proceed.
The window is the first day of last month onward ({"full": true}: everything since 2026-01-01).

Attribution, first match wins (`attribution`): api-key; resource-tag / resource-name /
request-label / principal-tag (carried on the line itself); resource-id (the app's own resource:
Bedrock application inference profile, Foundry resource); app-project; team-scope; unattributed.
"""

import json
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
from pyiceberg.expressions import AlwaysTrue, And, BooleanExpression, EqualTo, GreaterThanOrEqual

from helias_collectors import lake, state

if TYPE_CHECKING:
    from pyiceberg.table import Table

log = logging.getLogger(__name__)

WORKGROUP: Final = os.environ.get("ATHENA_WORKGROUP", "helias-billing")
RESULTS_BUCKET: Final = os.environ.get("ATHENA_RESULTS_BUCKET", "")
DIMS_KEY: Final = os.environ.get("DIMS_KEY", "_dims/helias-dims.json")
BRONZE: Final = lake.NAMESPACE
SILVER: Final = "silver"
GOLD: Final = "gold"
CATALOG: Final = '"s3tablescatalog/helias-billing"'
FULL_SINCE: Final = date(2026, 1, 1)

# bronze table -> (silver SQL file, silver table)
SOURCES: Final = {
    "openai_costs": ("cost_openai", "cost_line"),
    "anthropic_cost": ("cost_anthropic", "cost_line"),
    "gcp_billing": ("cost_gcp", "cost_line"),
    "aws_cur": ("cost_bedrock", "cost_line"),
    "azure_costs": ("cost_azure", "cost_line"),
    "openai_usage": ("usage_openai", "usage_line"),
    "anthropic_usage": ("usage_anthropic", "usage_line"),
}
COST_CARRY: Final = (
    "charge_type",
    "token_type_raw",
    "usage_quantity",
    "usage_unit",
    "tokens",
    "cost",
    "list_cost",
    "currency",
)
USAGE_CARRY: Final = ("input_tokens", "cached_input_tokens", "cache_write_tokens", "output_tokens", "requests")
# gold table -> its date column (the replaced window)
GOLD_TABLES: Final = {
    "spend_daily": "usage_date",
    "usage_daily": "usage_date",
    "model_unit_cost_daily": "usage_date",
    "budget_monthly": "usage_month",
    "reconciliation_daily": "usage_date",
}
# bronze table -> its usage date column (pipeline_health)
BRONZE_DATES: Final = {
    "openai_costs": "bucket_start", "openai_usage": "bucket_start", "anthropic_cost": "bucket_start",
    "anthropic_usage": "bucket_start", "gcp_billing": "usage_start_time", "aws_cur": "line_item_usage_start_date",
    "azure_costs": "ChargePeriodStart", "fx_rates": "rate_date",
}  # fmt: skip

S = pa.string()
DIMS: Final = {
    "dim_team_env": pa.schema(
        [pa.field(n, S) for n in ("team_env", "team", "team_name", "env", "cost_center", "department",
                                 "department_name", "sub_department", "sub_department_name")]
        + [pa.field("monthly_budget_usd", pa.int64())]
    ),
    "dim_app": pa.schema([pa.field(n, S) for n in ("app_id", "short_name", "app_name", "team", "cost_center")]),
    "dim_scope": pa.schema([pa.field(n, S) for n in ("platform", "scope_type", "scope_id", "team_env", "app_id")]),
    "dim_key": pa.schema([pa.field(n, S) for n in ("provider", "key_id", "key_name", "app_id", "short_name", "team",
                                                  "cost_center", "env", "valid_from", "valid_to")]),
}  # fmt: skip
# Join keys: a duplicate would fan out every cost line joined to it (double counting).
DIM_KEYS: Final = {
    "dim_team_env": ("team_env",),
    "dim_app": ("app_id",),
    "dim_scope": ("platform", "scope_id"),
    "dim_key": ("provider", "key_id"),
}
DOC_SECTION: Final = {"dim_team_env": "team_envs", "dim_app": "apps", "dim_scope": "scopes", "dim_key": "keys"}

type Json = dict[str, Any]

# --- shared conforming rules (SQL fragments; § is the input expression) ----------------

# Canonical model: drop routing prefixes (us., anthropic.), split CamelCase (NovaMicro), spaces
# and underscores to dashes, drop version dates (-2025-04-14, -20241022, -v1:0), lowercase.
MODEL_SQL: Final = (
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
TOKEN_TYPE_SQL: Final = """CASE
    WHEN § IS NULL THEN 'other'
    WHEN § = 'mixed' THEN 'mixed'
    WHEN regexp_like(§, '(?i)cache.?(write|creation)') THEN 'cache_write'
    WHEN regexp_like(§, '(?i)cache') THEN 'cached_input'
    WHEN regexp_like(§, '(?i)(output|outp\\b|completion)') THEN 'output'
    WHEN regexp_like(§, '(?i)(input|inp\\b|prompt|total|embedding)') THEN 'input'
    ELSE 'other'
END"""  # noqa: S105 - SQL, not a secret


def _sql(path: str) -> str:
    return resources.files("helias_collectors").joinpath(f"sql/{path}.sql").read_text()


def _fill(sql: str, since: date) -> str:
    return (
        sql.replace("__BRONZE__", f"{CATALOG}.{BRONZE}")
        .replace("__SILVER__", f"{CATALOG}.{SILVER}")
        .replace("__GOLD__", f"{CATALOG}.{GOLD}")
        .replace("__SINCE__", since.isoformat())
    )


def _enrich(stg: str, carry: tuple[str, ...]) -> str:
    """Attribute a staging query to key / app / team env / department and conform the model."""
    s = f"{CATALOG}.{SILVER}"
    carried = ",\n    ".join(f"r.{c}" for c in carry)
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
    LEFT JOIN {s}.dim_scope AS sc ON sc.platform = s.platform AND sc.scope_id = s.scope_id
    LEFT JOIN {s}.dim_team_env AS ste ON ste.team_env = sc.team_env
    -- The app's own resource (Bedrock application inference profile, Foundry resource).
    LEFT JOIN {s}.dim_scope AS rs ON rs.platform = s.platform AND rs.scope_id = s.resource_id
    LEFT JOIN {s}.dim_team_env AS rte ON rte.team_env = rs.team_env
),
resolved AS (
    SELECT
        a.*,
        coalesce(ap.short_name, a.key_short_name) AS app_short_name,
        coalesce(a.key_team, ap.team, a.scope_team) AS team_,
        coalesce(a.key_cost_center, ap.cost_center) AS app_cost_center,
        {MODEL_SQL.replace("§", "a.model_raw")} AS model
    FROM attributed AS a
    LEFT JOIN {s}.dim_app AS ap ON ap.app_id = a.app_id_
)
SELECT
    r.usage_date,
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
    r.model,
    {VENDOR_SQL.replace("§", "r.model")} AS model_vendor,
    r.attribution,
    r.bronze_table,
    r.bronze_row_key,
    r.bronze_source,
    {carried}
FROM resolved AS r
LEFT JOIN {s}.dim_team_env AS te ON te.team_env = r.team_ || '--' || r.env_
"""  # noqa: S608 - module constants and SQL files shipped in this package only


def silver_sql(stem: str, since: date) -> str:
    stg = _fill(_sql(f"silver/{stem}"), since)
    if stem.startswith("usage_"):
        return _enrich(stg, USAGE_CARRY)
    fx = f"{CATALOG}.{SILVER}.fx_daily"
    return f"""
SELECT
    e.*,
    {TOKEN_TYPE_SQL.replace("§", "e.token_type_raw")} AS token_type,
    fx.units_per_usd,
    e.cost / fx.units_per_usd AS cost_usd,
    -- List price (before discounts, credits, free tiers): billed cost is the number of record.
    e.list_cost / fx.units_per_usd AS list_cost_usd
FROM ({_enrich(stg, COST_CARRY)}) AS e
LEFT JOIN {fx} AS fx ON fx.currency = e.currency AND fx.rate_date = e.usage_date
"""  # noqa: S608 - constants only


def _sql_digest() -> str:
    """Changes when any SQL or conforming rule changes, so outputs are rebuilt."""
    return state.digest(
        [silver_sql(stem, FULL_SINCE) for stem, _ in SOURCES.values()]
        + [_sql("silver/fx_daily")]
        + [_sql(f"gold/{g}") for g in GOLD_TABLES]
        + [_health_sql(dict.fromkeys(BRONZE_DATES, 0))]
    )


# --- Athena + atomic Iceberg writes -------------------------------------------------


def athena(sql: str) -> list[list[str | None]]:
    """Run one statement in the workgroup; rows (header first). Raises with Athena's reason."""
    client = boto3.client("athena")
    qid = client.start_query_execution(QueryString=sql, WorkGroup=WORKGROUP)["QueryExecutionId"]
    while True:
        status = client.get_query_execution(QueryExecutionId=qid)["QueryExecution"]["Status"]
        if status["State"] in {"SUCCEEDED", "FAILED", "CANCELLED"}:
            break
        time.sleep(1)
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


def materialize(namespace: str, name: str, sql: str, where: BooleanExpression) -> int:
    """Replace the rows of namespace.name matching `where` with the query's result, in one snapshot."""
    data = unload(sql)
    table = _load(namespace, name)
    if data is None:
        if table is None:
            return 0
        data = table.schema().as_arrow().empty_table()
    else:
        data = lake.iceberg_compatible(data)
        data = data.append_column("_processed_at", pa.array([lake.now()] * data.num_rows, pa.timestamp("us", tz="UTC")))
        if table is None:
            table = lake.catalog().create_table((namespace, name), schema=data.schema, properties=lake.TABLE_PROPERTIES)
        else:
            with table.update_schema() as update:
                update.union_by_name(data.schema)
    table.overwrite(data, overwrite_filter=where)
    return data.num_rows


def _since(column: str, since: date) -> BooleanExpression:
    return GreaterThanOrEqual(term=column, literal=since.isoformat())  # ty: ignore[missing-argument]


# --- reference data -----------------------------------------------------------------


def load_dims() -> bool:
    """Replace silver.dim_* with the dimension document when it changed. True if it did."""
    body = boto3.client("s3").get_object(Bucket=lake.LANDING_BUCKET, Key=DIMS_KEY)["Body"].read()
    digest = state.digest(body.decode())
    if state.load("medallion_dims").get("digest") == digest and all(_load(SILVER, d) for d in DIMS):
        return False
    doc: Json = json.loads(body)
    for name, schema in DIMS.items():
        rows = [{f.name: r.get(f.name) for f in schema} for r in doc.get(DOC_SECTION[name], [])]
        keys = [tuple(r[k] for k in DIM_KEYS[name]) for r in rows]
        if dupes := sorted({k for k in keys if keys.count(k) > 1}, key=str):
            raise ValueError(f"silver.{name}: duplicate join keys {dupes} would double count; fix the registry")
        table = _load(SILVER, name) or lake.catalog().create_table(
            (SILVER, name), schema=schema, properties=lake.TABLE_PROPERTIES
        )
        with table.update_schema() as update:
            update.union_by_name(schema)  # a dimension gained a column
        table.overwrite(pa.Table.from_pylist(rows, schema=schema))
    state.save("medallion_dims", {"digest": digest, "at": lake.now().isoformat()})
    return True


# --- pipeline health ----------------------------------------------------------------


def _health_sql(present: dict[str, int | None]) -> str:
    """Per bronze table: rows, last ingest, last usage date; per silver source: lines, USD, gaps."""
    b, s = f"{CATALOG}.{BRONZE}", f"{CATALOG}.{SILVER}"
    ingested = {"aws_cur": "_ingested_at", "azure_costs": "_ingested_at"}
    bronze = "\n    UNION ALL\n".join(
        f"    SELECT '{t}' AS bronze_table, count(*) AS bronze_rows, "  # noqa: S608 - constants only
        f"to_iso8601(max({ingested.get(t, '_ingested_at')})) AS last_ingested_at, "
        f"max(CAST({col} AS date)) AS last_usage_date FROM {b}.{t}"
        for t, col in BRONZE_DATES.items()
        if present.get(t) is not None
    )
    return f"""
WITH bronze AS (
{bronze}
),
silver AS (
    SELECT bronze_table, count(*) AS silver_lines, sum(cost_usd) AS cost_usd,
           sum(CASE WHEN cost_usd IS NULL THEN 1 ELSE 0 END) AS lines_missing_fx,
           sum(CASE WHEN attribution = 'unattributed' THEN cost_usd ELSE 0e0 END) AS unattributed_usd,
           sum(CASE WHEN attribution = 'team-scope' THEN cost_usd ELSE 0e0 END) AS team_only_usd,
           sum(CASE WHEN key_retired THEN cost_usd ELSE 0e0 END) AS retired_key_usd,
           max(usage_date) AS last_silver_date
    FROM {s}.cost_line GROUP BY 1
    UNION ALL
    SELECT bronze_table, count(*), CAST(NULL AS double), 0, 0e0, 0e0, 0e0, max(usage_date)
    FROM {s}.usage_line GROUP BY 1
)
SELECT
    b.bronze_table, b.bronze_rows, b.last_ingested_at, b.last_usage_date,
    coalesce(s.silver_lines, 0) AS silver_lines, s.cost_usd, coalesce(s.lines_missing_fx, 0) AS lines_missing_fx,
    s.unattributed_usd, s.team_only_usd, s.retired_key_usd, s.last_silver_date,
    to_iso8601(current_timestamp) AS checked_at
FROM bronze AS b
LEFT JOIN silver AS s ON s.bronze_table = b.bronze_table
"""  # noqa: S608 - constants only


# --- orchestration ------------------------------------------------------------------


def _snapshots() -> dict[str, int | None]:
    cat = lake.catalog()
    out: dict[str, int | None] = {}
    for ns, name in [(BRONZE, t) for t in BRONZE_DATES] + [(SILVER, d) for d in DIMS]:
        try:
            snap = cat.load_table((ns, name)).current_snapshot()
            out[f"{ns}.{name}"] = snap.snapshot_id if snap else None
        except NoSuchTableError:
            out[f"{ns}.{name}"] = None
    return out


def window_start(today: date) -> date:
    """First day of last month: exports restate the current and previous month."""
    first = today.replace(day=1)
    return first.replace(year=first.year - 1, month=12) if first.month == 1 else first.replace(month=first.month - 1)


def refresh(*, full: bool = False) -> int:
    """Bring silver and gold up to date. Returns the number of tables rebuilt."""
    load_dims()
    snaps = _snapshots()
    if snaps.get(f"{BRONZE}.fx_rates") is None:
        return 0  # no FX yet (collect-fx runs hourly): nothing can be converted
    today = datetime.now(UTC).date()
    since = FULL_SINCE if full else window_start(today)
    previous = {} if full else state.load("medallion")
    everything = {
        "dims": {k: v for k, v in snaps.items() if k.startswith(f"{SILVER}.")},
        "fx": snaps[f"{BRONZE}.fx_rates"],
        "sql": _sql_digest(),
        "today": today.isoformat(),
        "since": since.isoformat(),
    }
    global_digest = state.digest(everything)
    global_changed = previous.get("global") != global_digest
    done: dict[str, int] = {} if global_changed else dict(previous.get("sources", {}))

    rebuilt, failures = 0, []
    if global_changed:
        materialize(SILVER, "fx_daily", _fill(_sql("silver/fx_daily"), since), AlwaysTrue())
        rebuilt += 1
    for table, (stem, target) in SOURCES.items():
        snap = snaps.get(f"{BRONZE}.{table}")
        if snap is None or done.get(table) == snap:
            continue
        where = And(_since("usage_date", since), EqualTo(term="bronze_table", literal=table))  # ty: ignore[missing-argument]
        try:
            materialize(SILVER, target, silver_sql(stem, since), where)
        except RuntimeError as err:
            log.exception("silver.%s from bronze.%s failed", target, table)
            failures.append(f"{table}: {err}")
            continue
        done[table] = snap
        rebuilt += 1

    if rebuilt:
        for name, column in GOLD_TABLES.items():
            try:
                materialize(GOLD, name, _fill(_sql(f"gold/{name}"), since), _since(column, since))
                rebuilt += 1
            except RuntimeError as err:
                log.exception("gold.%s failed", name)
                failures.append(f"gold.{name}: {err}")
        present = {t: snaps.get(f"{BRONZE}.{t}") for t in BRONZE_DATES}
        materialize(GOLD, "pipeline_health", _health_sql(present), AlwaysTrue())
        rebuilt += 1

    # A failed gold table must retry next run: forget the global digest so it rebuilds.
    gold_failed = any(f.startswith("gold.") for f in failures)
    state.save(
        "medallion",
        {"global": None if gold_failed else global_digest, "sources": done, "since": since.isoformat(),
         "at": lake.now().isoformat(), "failures": failures},
    )  # fmt: skip
    if failures:
        raise RuntimeError(f"medallion: {len(failures)} failed: {failures}")
    return rebuilt
