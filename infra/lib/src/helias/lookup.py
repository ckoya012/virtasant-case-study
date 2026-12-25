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
import json
import re
import subprocess
import sys
from typing import TYPE_CHECKING, Final

from helias.registry import find_registry, load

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


DIMS_KEY_OBJECT = "_dims/key-lookup.json"  # in the billing landing bucket; S3 keeps every version


def dims_rows(table: list[CsvRow] | None = None) -> list[dict[str, str | None]]:
    """The key lookup as the billing pipeline's reference rows (silver.dim_key), sorted.
    Used by both the billing stack (on deploy) and publish() (after a key change)."""
    rows = [
        {
            "provider": r["provider"],
            "key_id": r["provider_key_id"],
            "key_name": r["key_name"],
            "app_id": r["app_id"],
            "short_name": r["short_name"],  # kept for retired apps that left the registry
            "team": r["team"],
            "cost_center": r["cost_center"],
            "env": r["env"],
            "valid_from": r["from"] or None,
            "valid_to": r["to"] or None,
        }
        for r in (read() if table is None else table)
        if r["provider_key_id"]
    ]
    return sorted(rows, key=lambda k: (k["provider"], k["key_id"]))


def dims_document(table: list[CsvRow] | None = None) -> str:
    return json.dumps({"keys": dims_rows(table)}, sort_keys=True, indent=1)


def publish() -> None:
    """Upload the key lookup to the billing landing bucket, so new keys are attributed on the
    next refresh without a billing deploy. Best effort: a failure only warns."""
    try:
        from helias import stacks  # noqa: PLC0415 - needs the Pulumi CLI; only for publishing

        bucket = stacks.output("billing", "landing_bucket")
        subprocess.run(
            ["aws", "s3", "cp", "-", f"s3://{bucket}/{DIMS_KEY_OBJECT}", "--content-type", "application/json"],
            input=dims_document(), text=True, check=True, capture_output=True,
        )  # fmt: skip
        sys.stderr.write(f"registry/key-lookup.csv: published to s3://{bucket}/{DIMS_KEY_OBJECT}\n")
    except Exception as err:
        sys.stderr.write(f"warning: key lookup not published ({err}); `pulumi up` in billing/ publishes it too\n")


def upsert(rows: Iterable[LookupRow], *, close_others_for: str | None = None) -> None:
    """Add rows, replacing open rows for the same key. Closed rows (with `to`) are kept as history.

    With `close_others_for="openai"`, open rows for that provider whose key isn't in
    `rows` are closed with today's date: the key was deleted, but its history stays.
    Only rows of registry apps are closed: a key for an app outside the registry (an
    existing project mapped to a team by hand) isn't managed by the CLIs, so stays open."""
    rows = list(rows)
    table = read()
    if close_others_for:
        current = {str(r["provider_key_id"]) for r in rows}
        managed = {a.id for team in load().teams for a in team.apps}
        today = dt.date.today().isoformat()
        for r in table:
            if (
                r["provider"] == close_others_for
                and not r["to"]
                and r["provider_key_id"] not in current
                and r["app_id"] in managed
            ):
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
    publish()
