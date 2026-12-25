"""Dated dimensions: intervals from snapshots, effective_from, and the first changed day."""

from datetime import UTC, date, datetime

import pytest
from helias_collectors import history

COLS = ["team_env", "cost_center"]


def snap(day: str, *rows: dict) -> tuple[datetime, dict]:
    return datetime.fromisoformat(f"{day}T12:00:00").replace(tzinfo=UTC), {"team_envs": list(rows)}


def build(*snaps: tuple[datetime, dict]) -> list[dict]:
    return sorted(history.dated(list(snaps), "team_envs", ("team_env",), COLS), key=lambda r: r["valid_from"])


def test_first_snapshot_covers_all_history_and_changes_apply_from_their_day() -> None:
    rows = build(
        snap("2026-03-01", {"team_env": "a--prod", "cost_center": "cc-1"}),
        snap("2026-05-10", {"team_env": "a--prod", "cost_center": "cc-2"}),
    )
    assert [(r["cost_center"], r["valid_from"], r["valid_to"]) for r in rows] == [
        ("cc-1", history.BEGINNING, date(2026, 5, 10)),
        ("cc-2", date(2026, 5, 10), None),
    ]


def test_unchanged_snapshots_add_no_intervals() -> None:
    row = {"team_env": "a--prod", "cost_center": "cc-1"}
    assert len(build(snap("2026-03-01", row), snap("2026-04-01", row), snap("2026-05-01", row))) == 1


def test_effective_from_backdates_and_cuts_earlier_intervals() -> None:
    rows = build(
        snap("2026-01-01", {"team_env": "a--prod", "cost_center": "cc-1"}),
        snap("2026-03-01", {"team_env": "a--prod", "cost_center": "cc-2"}),
        snap("2026-06-01", {"team_env": "a--prod", "cost_center": "cc-3", "effective_from": "2026-02-01"}),
    )
    assert [(r["cost_center"], r["valid_from"], r["valid_to"]) for r in rows] == [
        ("cc-1", history.BEGINNING, date(2026, 2, 1)),
        ("cc-3", date(2026, 2, 1), None),  # cc-2 is fully superseded
    ]


def test_effective_from_backdates_an_unchanged_row() -> None:
    """An entity first seen later but known to have existed earlier: same content, earlier start."""
    rows = build(
        snap("2026-01-01", {"team_env": "a--prod", "cost_center": "cc-1"}),
        snap("2026-12-20", {"team_env": "a--prod", "cost_center": "cc-1"},
             {"team_env": "b--prod", "cost_center": "cc-9"}),
        snap("2026-12-25", {"team_env": "a--prod", "cost_center": "cc-1"},
             {"team_env": "b--prod", "cost_center": "cc-9", "effective_from": "2025-01-01"}),
    )  # fmt: skip
    b = [(r["valid_from"], r["valid_to"]) for r in rows if r["team_env"] == "b--prod"]
    assert b == [(date(2025, 1, 1), None)]
    a_ = [(r["valid_from"], r["valid_to"]) for r in rows if r["team_env"] == "a--prod"]
    assert a_ == [(history.BEGINNING, None)]  # untouched: no effective_from


def test_a_later_effective_from_on_an_unchanged_row_changes_nothing() -> None:
    rows = build(
        snap("2026-01-01", {"team_env": "a--prod", "cost_center": "cc-1"}),
        snap("2026-06-01", {"team_env": "a--prod", "cost_center": "cc-1", "effective_from": "2026-03-01"}),
    )
    assert [(r["valid_from"], r["valid_to"]) for r in rows] == [(history.BEGINNING, None)]


def test_removed_entities_close() -> None:
    rows = build(snap("2026-01-01", {"team_env": "a--prod", "cost_center": "cc-1"}), snap("2026-04-01"))
    assert rows[0]["valid_to"] == date(2026, 4, 1)


def test_duplicate_identity_in_one_snapshot_fails() -> None:
    row = {"team_env": "a--prod", "cost_center": "cc-1"}
    with pytest.raises(history.DimError, match="duplicate"):
        build(snap("2026-01-01", row, row))


def test_first_difference_is_the_change_day() -> None:
    old = build(snap("2026-01-01", {"team_env": "a--prod", "cost_center": "cc-1"}))
    new = build(
        snap("2026-01-01", {"team_env": "a--prod", "cost_center": "cc-1"}),
        snap("2026-05-10", {"team_env": "a--prod", "cost_center": "cc-2"}),
    )
    assert history.first_difference(old, new, ("team_env",)) == date(2026, 5, 10)
    assert history.first_difference(new, new, ("team_env",)) is None
