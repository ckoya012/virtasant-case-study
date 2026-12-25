"""Reference data with history: who owned what, when.

    landing/_dims/helias-dims.json    team envs, apps, scopes, models   (written by `pulumi up`)
    landing/_dims/key-lookup.json     every key ever issued, with dates (pulumi up + key CLIs)
        S3 keeps every version of both (bucket versioning); each version is a registry snapshot.

    bronze.registry_snapshots         one row per version: object, version id, observed_at, content
    silver.dim_team_env / dim_app / dim_scope
                                      dated (valid_from inclusive, valid_to exclusive, NULL = current):
                                      the mapping in force on each day, built from the snapshots
    silver.dim_key, silver.dim_model  current only: keys carry their own from/to dates and never
                                      change owner; the model catalog is classification

A version's row applies from the day it was observed. A row with `effective_from` applies
from that date instead (a correction or a reorganisation recorded with its real date);
earlier intervals for the same key are cut back to it. The first snapshot applies to all
earlier history. History is therefore never rewritten silently: it changes only when a new
dated fact says so, and only from that fact's date.
"""

import json
from dataclasses import dataclass
from datetime import UTC, date, datetime
from typing import TYPE_CHECKING, Any, Final

import boto3
import pyarrow as pa
from pyiceberg.exceptions import NoSuchTableError

from helias_collectors import lake

if TYPE_CHECKING:
    from pyiceberg.table import Table

DIMS_OBJECTS: Final = (f"{lake.DIMS_PREFIX}helias-dims.json", f"{lake.DIMS_PREFIX}key-lookup.json")
BEGINNING: Final = date(1970, 1, 1)
SILVER: Final = lake.SILVER
SNAPSHOTS: Final = "registry_snapshots"

type Row = dict[str, Any]

S = pa.string()
SNAPSHOT_SCHEMA: Final = pa.schema([
    pa.field("object_key", S), pa.field("version_id", S), pa.field("observed_at", pa.timestamp("us", tz="UTC")),
    pa.field("content", S), pa.field("_ingested_at", pa.timestamp("us", tz="UTC")),
])  # fmt: skip
_VALID = [pa.field("valid_from", pa.date32()), pa.field("valid_to", pa.date32())]


def _strings(*names: str) -> list[pa.Field]:
    return [pa.field(n, S) for n in names]


DIMS: Final = {
    "dim_team_env": pa.schema(
        [
            *_strings("team_env", "team", "team_name", "env", "cost_center", "department", "department_name"),
            *_strings("sub_department", "sub_department_name"), pa.field("monthly_budget_usd", pa.int64()), *_VALID]
    ),
    "dim_app": pa.schema(_strings("app_id", "short_name", "app_name", "team", "cost_center") + _VALID),
    "dim_scope": pa.schema(_strings("platform", "scope_type", "scope_id", "team_env", "app_id") + _VALID),
    "dim_key": pa.schema(_strings("provider", "key_id", "key_name", "app_id", "short_name", "team", "cost_center",
                                  "env", "valid_from", "valid_to")),
    "dim_model": pa.schema(_strings("alias", "model", "vendor", "family")),
}  # fmt: skip
# Dated dimensions: document section and identity columns. A duplicate identity in one
# snapshot would fan out every line joined to it, so it fails the run.
DATED: Final = {
    "dim_team_env": ("team_envs", ("team_env",)),
    "dim_app": ("apps", ("app_id",)),
    "dim_scope": ("scopes", ("platform", "scope_id")),
}


class DimError(ValueError):
    pass


# --- bronze: snapshots --------------------------------------------------------------


def _table(namespace: str, name: str, schema: pa.Schema) -> Table:
    cat = lake.catalog()
    try:
        return cat.load_table((namespace, name))
    except NoSuchTableError:
        return cat.create_table((namespace, name), schema=schema, properties=lake.TABLE_PROPERTIES)


def sync_snapshots() -> int:
    """Copy every new S3 version of the reference documents into bronze. Returns versions added."""
    s3 = boto3.client("s3")
    table = _table(lake.NAMESPACE, SNAPSHOTS, SNAPSHOT_SCHEMA)
    known = set(table.scan(selected_fields=("version_id",)).to_arrow()["version_id"].to_pylist())
    rows: list[Row] = []
    for key in DIMS_OBJECTS:
        pages = s3.get_paginator("list_object_versions").paginate(Bucket=lake.LANDING_BUCKET, Prefix=key)
        for v in (v for p in pages for v in p.get("Versions", []) if v["Key"] == key):
            if v["VersionId"] in known:
                continue
            body = s3.get_object(Bucket=lake.LANDING_BUCKET, Key=key, VersionId=v["VersionId"])["Body"].read()
            rows.append({"object_key": key, "version_id": v["VersionId"], "observed_at": v["LastModified"],
                         "content": body.decode(), "_ingested_at": lake.now()})  # fmt: skip
    if rows:
        table.append(pa.Table.from_pylist(rows, schema=SNAPSHOT_SCHEMA))
    return len(rows)


def snapshots() -> dict[str, list[tuple[datetime, Row]]]:
    """object key -> [(observed_at, parsed document)], oldest first."""
    data = _table(lake.NAMESPACE, SNAPSHOTS, SNAPSHOT_SCHEMA).scan().to_arrow().to_pylist()
    out: dict[str, list[tuple[datetime, Row]]] = {k: [] for k in DIMS_OBJECTS}
    for r in sorted(data, key=lambda r: (r["observed_at"], r["version_id"])):
        out.setdefault(r["object_key"], []).append((r["observed_at"], json.loads(r["content"])))
    return out


# --- silver: dated dimensions -------------------------------------------------------


@dataclass(slots=True)
class _Interval:
    row: Row
    valid_from: date
    valid_to: date | None


def dated(versions: list[tuple[datetime, Row]], section: str, ident: tuple[str, ...], columns: list[str]) -> list[Row]:
    """Type-2 history of one section across snapshots (see module docstring)."""
    history: dict[tuple[Any, ...], list[_Interval]] = {}
    for i, (observed, doc) in enumerate(versions):
        day = BEGINNING if i == 0 else observed.astimezone(UTC).date()
        rows = [
            {c: r.get(c) for c in columns} | {"effective_from": r.get("effective_from")} for r in doc.get(section, [])
        ]
        keys = [tuple(r[c] for c in ident) for r in rows]
        if dupes := sorted({k for k in keys if keys.count(k) > 1}, key=str):
            raise DimError(f"{section}: duplicate {ident} {dupes} in the snapshot observed {observed}")
        current = dict(zip(keys, rows, strict=True))
        for k, intervals in history.items():
            open_ = intervals[-1] if intervals and intervals[-1].valid_to is None else None
            if open_ and k not in current:
                open_.valid_to = day  # removed from the registry
        for k, r in current.items():
            content = {c: r[c] for c in columns}
            intervals = history.setdefault(k, [])
            open_ = intervals[-1] if intervals and intervals[-1].valid_to is None else None
            start = day
            if r["effective_from"] and i > 0:
                start = min(day, date.fromisoformat(str(r["effective_from"])))
            # Unchanged: nothing to record, unless effective_from says it has held since earlier
            # than its current interval (an entity that existed before the registry first saw it).
            if open_ and open_.row == content and start >= open_.valid_from:
                continue
            # Cut every interval that reaches past the new start; drop those it fully covers.
            kept = []
            for iv in intervals:
                if iv.valid_from >= start:
                    continue
                if iv.valid_to is None or iv.valid_to > start:
                    iv.valid_to = start
                kept.append(iv)
            kept.append(_Interval(content, start, None))
            history[k] = kept
    return [iv.row | {"valid_from": iv.valid_from, "valid_to": iv.valid_to} for ivs in history.values() for iv in ivs]


def _at(intervals: list[Row], day: date) -> Row | None:
    for r in intervals:
        if r["valid_from"] <= day and (r["valid_to"] is None or day < r["valid_to"]):
            return {k: v for k, v in r.items() if k not in ("valid_from", "valid_to")}
    return None


def first_difference(old: list[Row], new: list[Row], ident: tuple[str, ...]) -> date | None:
    """The earliest day on which some identity maps differently under `new` than under `old`."""

    def group(rows: list[Row]) -> dict[tuple[Any, ...], list[Row]]:
        out: dict[tuple[Any, ...], list[Row]] = {}
        for r in rows:
            out.setdefault(tuple(r[c] for c in ident), []).append(r)
        return out

    a, b = group(old), group(new)
    earliest: date | None = None
    for k in a.keys() | b.keys():
        ra, rb = a.get(k, []), b.get(k, [])
        bounds = sorted(
            {BEGINNING} | {r["valid_from"] for r in ra + rb} | {r["valid_to"] for r in ra + rb if r["valid_to"]}
        )
        for d in bounds:
            if _at(ra, d) != _at(rb, d):
                earliest = d if earliest is None else min(earliest, d)
                break
    return earliest


@dataclass(frozen=True, slots=True)
class DimsChange:
    changed: bool
    affected_from: date | None  # rebuild months from here (None: nothing to rebuild)


def _read(name: str) -> list[Row]:
    try:
        return lake.catalog().load_table((SILVER, name)).scan().to_arrow().to_pylist()
    except NoSuchTableError:
        return []


def _write(name: str, rows: list[Row]) -> None:
    schema = DIMS[name]
    table = _table(SILVER, name, schema)
    with table.update_schema() as update:
        update.union_by_name(schema)
    table.overwrite(pa.Table.from_pylist([{f.name: r.get(f.name) for f in schema} for r in rows], schema=schema))


def refresh_dims(today: date) -> DimsChange:
    """Rebuild the silver dimensions from bronze snapshots; report the earliest affected day."""
    sync_snapshots()
    snaps = snapshots()
    dims_versions = snaps.get(DIMS_OBJECTS[0], [])
    if not dims_versions:
        return DimsChange(changed=False, affected_from=None)
    affected: list[date] = []
    changed = False
    for name, (section, ident) in DATED.items():
        columns = [f.name for f in DIMS[name] if f.name not in ("valid_from", "valid_to")]
        new = dated(dims_versions, section, ident, columns)
        old = _read(name)
        when = first_difference(old, new, ident)
        if when is not None or len(old) != len(new):  # equal mappings re-split into intervals: rewrite only
            changed = True
            if when is not None:
                affected.append(when)
            _write(name, new)

    # Keys: current only, dated by their own from/to. A new or changed key applies from its from date.
    key_versions = snaps.get(DIMS_OBJECTS[1]) or dims_versions
    keys = key_versions[-1][1].get("keys", [])
    ids = [(k["provider"], k["key_id"]) for k in keys]
    if dupes := sorted({i for i in ids if ids.count(i) > 1}):
        raise DimError(f"keys: duplicate (provider, key_id) {dupes}")
    old_keys = {(r["provider"], r["key_id"]): r for r in _read("dim_key")}
    new_keys = {(k["provider"], k["key_id"]): {f.name: k.get(f.name) for f in DIMS["dim_key"]} for k in keys}
    if diff := [k for k in old_keys.keys() | new_keys.keys() if old_keys.get(k) != new_keys.get(k)]:
        changed = True
        starts = [str((new_keys.get(k) or old_keys[k]).get("valid_from") or "") for k in diff]
        affected.append(min((date.fromisoformat(s) for s in starts if s), default=BEGINNING))
        _write("dim_key", list(new_keys.values()))

    # Model catalog: classification, applied going forward (from the current month); an
    # explicit rebuild restates earlier months.
    models = [{"alias": a, "model": m["model"], "vendor": m["vendor"], "family": m.get("family")}
              for m in dims_versions[-1][1].get("models", []) for a in [m["model"], *m.get("aliases", [])]]  # fmt: skip
    aliases = [m["alias"] for m in models]
    if dupes := sorted({a for a in aliases if aliases.count(a) > 1}):
        raise DimError(f"models: alias used twice {dupes}")
    if sorted(_read("dim_model"), key=lambda r: r["alias"]) != sorted(models, key=lambda r: r["alias"]):
        changed = True
        affected.append(today.replace(day=1))
        _write("dim_model", models)
    return DimsChange(changed=changed, affected_from=min(affected) if affected else None)
