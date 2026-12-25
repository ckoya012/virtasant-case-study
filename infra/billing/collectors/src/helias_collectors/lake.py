"""The raw zone: Iceberg tables in S3 Tables, plus the landing bucket for original files.

S3 Tables exposes an Iceberg REST catalog, so PyIceberg talks to it directly with
SigV4 (signing name `s3tables`). The table bucket ARN is the warehouse.

Every raw table has three lineage columns on top of its typed columns:

    _row_key       stable key for one provider row (bucket + dimensions); upserts match on it
    _ingested_at   when this collector wrote the row
    _source        endpoint or file the row came from
    raw            the provider's original JSON for the row
"""

import gzip
import json
import os
from datetime import UTC, datetime
from functools import cache
from typing import TYPE_CHECKING, Any, Final

import boto3
import pyarrow as pa
from pyiceberg.catalog import load_catalog
from pyiceberg.exceptions import NoSuchTableError
from pyiceberg.expressions import And, BooleanExpression, EqualTo, GreaterThanOrEqual, In, Not
from pyiceberg.transforms import MonthTransform

if TYPE_CHECKING:
    from pyiceberg.catalog import Catalog
    from pyiceberg.table import Table

REGION: Final = os.environ.get("AWS_REGION", "us-east-1")
TABLE_BUCKET_ARN: Final = os.environ["TABLE_BUCKET_ARN"]
# The lake tier. Unset: the real lake (bronze / silver / gold). LAKE_TIER=demo: a separate set of
# namespaces (demo_bronze / demo_silver / demo_gold) with its own landing prefix, state, locks,
# dimension files and CloudWatch namespace, so mock history runs through the real pipeline
# without touching real data, real checks or the alarms. See demo.py.
TIER: Final = os.environ.get("LAKE_TIER", "")
_P: Final = f"{TIER}_" if TIER else ""
NAMESPACE: Final = os.environ.get("NAMESPACE", f"{_P}bronze")  # the bronze tier
SILVER: Final = f"{_P}silver"
GOLD: Final = f"{_P}gold"
LANDING_PREFIX: Final = f"{TIER}/" if TIER else ""  # originals: <prefix><provider>/<dataset>/...
STATE_PREFIX: Final = f"_state/{TIER}/" if TIER else "_state/"
LOCK_PREFIX: Final = f"_locks/{TIER}/" if TIER else "_locks/"
DIMS_PREFIX: Final = f"_dims/{TIER}/" if TIER else "_dims/"
METRICS_NAMESPACE: Final = "Helias/BillingDemo" if TIER else "Helias/Billing"  # no alarms watch the demo
LANDING_BUCKET: Final = os.environ["LANDING_BUCKET"]

# Pinned rather than left to the PyIceberg default: zstd gives the smallest files for
# repetitive billing rows (fewer bytes scanned per query) and every engine reads it.
TABLE_PROPERTIES: Final = {"write.parquet.compression-codec": "zstd"}

LINEAGE: Final = [
    pa.field("_row_key", pa.string(), nullable=False),
    pa.field("_ingested_at", pa.timestamp("us", tz="UTC"), nullable=False),
    pa.field("_source", pa.string()),
    pa.field("raw", pa.string()),
]

type Row = dict[str, Any]


@cache
def catalog() -> Catalog:
    return load_catalog(
        "s3tables",
        type="rest",
        uri=f"https://s3tables.{REGION}.amazonaws.com/iceberg",
        warehouse=TABLE_BUCKET_ARN,
        **{"rest.sigv4-enabled": "true", "rest.signing-name": "s3tables", "rest.signing-region": REGION},
    )


def partition_field(name: str) -> tuple[str, str] | None:
    """(partition field name, transform) of a bronze table in the source catalog."""
    from helias_collectors.sources import BY_TABLE  # noqa: PLC0415 - sources is a leaf module

    if (source := BY_TABLE.get(name)) is None:
        return None
    transform, column = source.partition
    return (f"{column}_month" if transform == "month" else column), transform


def ensure_partitioned(name: str, tbl: Table) -> Table:
    """Give a bronze table its catalog partitioning if it has none (new tables, or a migration)."""
    from helias_collectors.sources import BY_TABLE  # noqa: PLC0415

    if (source := BY_TABLE.get(name)) is None or tbl.spec().fields:
        return tbl
    transform, column = source.partition
    with tbl.update_spec() as spec:
        if transform == "month":
            spec.add_field(column, MonthTransform(), f"{column}_month")
        else:
            spec.add_identity(column)
    return tbl


def table(name: str, schema: pa.Schema) -> Table:
    """Load bronze.<name>, creating it (partitioned per the source catalog) on first use."""
    cat = catalog()
    cat.create_namespace_if_not_exists(NAMESPACE)
    try:
        return cat.load_table((NAMESPACE, name))
    except NoSuchTableError:
        return ensure_partitioned(name, cat.create_table((NAMESPACE, name), schema=schema, properties=TABLE_PROPERTIES))


def with_lineage(*fields: pa.Field) -> pa.Schema:
    return pa.schema([*fields, *LINEAGE])


def now() -> datetime:
    return datetime.now(UTC)


def to_arrow(rows: list[Row], schema: pa.Schema) -> pa.Table:
    return pa.Table.from_pylist(rows, schema=schema)


def window(column: str, start: datetime, **equals: str) -> BooleanExpression:
    """Rows of one re-read window: column >= start, plus equality filters (e.g. endpoint)."""
    expr: BooleanExpression = GreaterThanOrEqual(term=column, literal=start.isoformat())  # ty: ignore[missing-argument]
    for col, value in equals.items():
        expr = And(expr, EqualTo(term=col, literal=value))  # ty: ignore[missing-argument]
    return expr


def upsert(name: str, schema: pa.Schema, rows: list[Row], *, prune: BooleanExpression | None = None) -> int:
    """Insert new rows and update changed ones, matching on _row_key. Returns rows written.

    A row counts as changed only when the provider's data (`raw`) differs from the stored
    row; _ingested_at and _source differ on every run, so without this check every re-read
    of the window would rewrite every row and add a snapshot each run.

    prune: the window that was just re-read in full. Stored rows inside it whose key the
    provider no longer returns are deleted (a revised-away line would otherwise be counted
    forever). An empty read never prunes, so an outage can't wipe a window.
    """
    # Upsert refuses a batch (or table) holding one key twice; the last row for a key wins.
    batch = {r["_row_key"]: r for r in rows}
    if not batch:
        return 0
    tbl = table(name, schema)
    if prune is not None:
        gone = And(prune, Not(In(term="_row_key", literals=set(batch))))
        if tbl.scan(row_filter=gone, selected_fields=("_row_key",), limit=1).to_arrow().num_rows:
            tbl.delete(delete_filter=gone)
    match = In(term="_row_key", literals=set(batch))
    stored = tbl.scan(row_filter=match, selected_fields=("_row_key", "raw")).to_arrow()
    unchanged = {
        k
        for k, raw in zip(stored["_row_key"].to_pylist(), stored["raw"].to_pylist(), strict=True)
        if batch[k]["raw"] == raw
    }
    changed = [r for k, r in batch.items() if k not in unchanged]
    if not changed:
        return 0
    result = tbl.upsert(to_arrow(changed, schema), join_cols=["_row_key"])
    return result.rows_inserted + result.rows_updated


def iceberg_compatible(data: pa.Table) -> pa.Table:
    """Iceberg v2 stores timestamps in microseconds; providers (Azure) write nanoseconds."""
    fields = [
        f.with_type(pa.timestamp("us", tz=f.type.tz)) if pa.types.is_timestamp(f.type) and f.type.unit == "ns" else f
        for f in data.schema
    ]
    return data.cast(pa.schema(fields, metadata=data.schema.metadata), safe=False)


def replace_period(name: str, data: pa.Table, period: str, source: str) -> int:
    """Replace one billing period of raw.<name> with `data` (the provider's file schema).

    For exports that redeliver a whole period each time (AWS CUR, Azure Cost Management):
    adds billing_period, _ingested_at and _source, widens the table schema to any new
    columns, then overwrites the rows where billing_period == period. Returns rows written.
    """
    n, at = data.num_rows, now()
    data = (
        iceberg_compatible(data)
        .append_column("billing_period", pa.array([period] * n, pa.string()))
        .append_column("_ingested_at", pa.array([at] * n, pa.timestamp("us", tz="UTC")))
        .append_column("_source", pa.array([source] * n, pa.string()))
    )
    cat = catalog()
    cat.create_namespace_if_not_exists(NAMESPACE)
    try:
        tbl = cat.load_table((NAMESPACE, name))
        with tbl.update_schema() as update:
            update.union_by_name(data.schema)  # providers add columns over time
    except NoSuchTableError:
        tbl = ensure_partitioned(
            name, cat.create_table((NAMESPACE, name), schema=data.schema, properties=TABLE_PROPERTIES)
        )
    # ty misreads EqualTo's pydantic-generated __init__; this is the documented call.
    tbl.overwrite(data, overwrite_filter=EqualTo(term="billing_period", literal=period))  # ty: ignore[missing-argument]
    return n


def heartbeat(name: str) -> None:
    """Record that a collector run finished (the freshness monitor reads these)."""
    boto3.client("s3").put_object(
        Bucket=LANDING_BUCKET, Key=f"{STATE_PREFIX}heartbeat/{name}.json",
        Body=json.dumps({"at": now().isoformat()}).encode(), ContentType="application/json",
    )  # fmt: skip


def land(provider: str, dataset: str, payload: object, at: datetime) -> str:
    """Keep the provider's original response, gzipped, under landing/<provider>/<dataset>/dt=..."""
    key = f"{LANDING_PREFIX}{provider}/{dataset}/dt={at:%Y-%m-%d}/{at:%H%M%S}.json.gz"
    boto3.client("s3").put_object(
        Bucket=LANDING_BUCKET,
        Key=key,
        Body=gzip.compress(json.dumps(payload, separators=(",", ":")).encode()),
        ContentType="application/json",
        ContentEncoding="gzip",
    )
    return key
