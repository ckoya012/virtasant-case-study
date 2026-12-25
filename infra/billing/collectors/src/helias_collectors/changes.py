"""Which months of a bronze table changed since a given snapshot (from Iceberg metadata).

Every commit records the data files it added and deleted, with their partition values.
Bronze is partitioned by month (or billing period), so the months a refresh must rebuild
are exactly the partitions touched by commits after the last processed snapshot: late
corrections to old months are caught, and nothing outside them is rebuilt.

Returns None when that can't be known (no previous snapshot, it has expired, or a file
predates partitioning): the caller then rebuilds every month of the source.
"""

from datetime import date
from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from pyiceberg.table import Table


def month_of(value: object, transform: str) -> date | None:
    """A partition value as the first day of its month."""
    if value is None:
        return None
    if transform == "month":  # months since 1970-01
        n = int(value)  # ty: ignore[invalid-argument-type]
        return date(1970 + n // 12, n % 12 + 1, 1)
    text = str(value)  # identity on a 'YYYY-MM' billing period
    return date(int(text[:4]), int(text[5:7]), 1)


def changed_months(table: Table, since_snapshot_id: int | None, field: str, transform: str) -> set[date] | None:
    """Months touched by commits after `since_snapshot_id`; None if unknowable (rebuild all)."""
    current = table.current_snapshot()
    if current is None or since_snapshot_id == current.snapshot_id:
        return set()
    snapshots = sorted(table.metadata.snapshots, key=lambda s: s.sequence_number or 0)
    ids = [s.snapshot_id for s in snapshots]
    if since_snapshot_id is None or since_snapshot_id not in ids:
        return None  # never processed, or expired by table maintenance: can't tell what changed
    months: set[date] = set()
    for snap in snapshots[ids.index(since_snapshot_id) + 1 :]:
        entries = table.inspect.entries(snapshot_id=snap.snapshot_id).to_pylist()
        for e in entries:
            if e.get("snapshot_id") != snap.snapshot_id or e.get("status") not in (1, 2):  # 1 added, 2 deleted
                continue
            partition = (e.get("data_file") or {}).get("partition") or {}
            month = month_of(partition.get(field), transform)
            if month is None:
                return None  # written before the table was partitioned (or a null partition)
            months.add(month)
    return months
