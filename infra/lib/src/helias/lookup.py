"""The key lookup table: provider key ID -> app -> team -> cost center, with dates.

Stored as registry/key-lookup.csv. It holds key IDs and names, never secrets.
The tools that create keys outside Pulumi upsert their rows here; Pulumi stacks
export the same rows as `helias_key_lookup`.

A row is keyed on (provider, provider_key_id). When an app moves to another
team, close its open row by setting `to`, and add a new row with the new team,
cost center and `from` date. The key itself doesn't change.
"""

import csv
import datetime as dt
import re
from typing import TYPE_CHECKING, Final

from helias.registry import find_registry

if TYPE_CHECKING:
    from collections.abc import Iterable
    from pathlib import Path

    from helias.registry import LookupRow

FIELDS: Final = (
    "provider",
    "provider_key_id",
    "key_name",
    "app_id",
    "short_name",
    "cost_center",
    "team",
    "env",
    "from",
    "to",
)

type CsvRow = dict[str, str]


def path() -> Path:
    """registry/key-lookup.csv, next to helias.yaml."""
    return find_registry().with_name("key-lookup.csv")


def env_var(provider: str, key_name: str) -> str:
    """openai, app6101--copywriter--prod--02 -> HELIAS_OPENAI_APP9012_FRAUD_ALERT_PROD_02"""
    return "HELIAS_" + re.sub(r"[^A-Z0-9]+", "_", f"{provider}_{key_name}".upper())


def read() -> list[CsvRow]:
    if not (csv_path := path()).exists():
        return []
    with csv_path.open(newline="") as f:
        return list(csv.DictReader(f))


def _is_open_row_for(existing: CsvRow, row: CsvRow) -> bool:
    return (
        existing["provider"] == row["provider"]
        and existing["provider_key_id"] == row["provider_key_id"]
        and not existing["to"]
    )


def upsert(rows: Iterable[LookupRow], *, close_others_for: str | None = None) -> None:
    """Add rows, replacing open rows for the same key. Closed rows (with `to`) are kept as history.

    With `close_others_for="openai"`, open rows for that provider whose key isn't in
    `rows` are closed with today's date: the key was deleted, but its history stays."""
    rows = list(rows)
    table = read()
    if close_others_for:
        current = {str(r["provider_key_id"]) for r in rows}
        today = dt.date.today().isoformat()
        for r in table:
            if r["provider"] == close_others_for and not r["to"] and r["provider_key_id"] not in current:
                r["to"] = today
    for row in rows:
        flat: CsvRow = {k: "" if row.get(k) is None else str(row.get(k)) for k in FIELDS}
        table = [r for r in table if not _is_open_row_for(r, flat)]
        table.append(flat)
    table.sort(key=lambda r: (r["provider"], r["key_name"], r["from"]))
    with path().open("w", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        writer.writerows(table)
    # The lookup is local-only (not in git): back it up so a new key ID never lives on one laptop.
    from helias import local_config  # noqa: PLC0415 - local_config imports this module's package

    local_config.push_after_change("registry/key-lookup.csv")
