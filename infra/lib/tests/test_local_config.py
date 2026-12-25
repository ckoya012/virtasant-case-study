"""Backup / restore of the local-only files: pull never clobbers a differing local file."""

import json
from typing import TYPE_CHECKING

import pytest

from helias import local_config

if TYPE_CHECKING:
    from pathlib import Path


@pytest.fixture
def stored(monkeypatch: pytest.MonkeyPatch) -> dict[str, str]:
    files: dict[str, str] = {}
    monkeypatch.setattr(local_config.secrets, "has_value", lambda _name: bool(files))
    monkeypatch.setattr(local_config.secrets, "get", lambda _name: json.dumps({"format": 1, "files": files}))
    return files


def test_pull_writes_missing_and_keeps_conflicts(tmp_path: Path, stored: dict[str, str]) -> None:
    stored |= {"registry/helias.local.yaml": "a: 1\n", "registry/key-lookup.csv": "h\n"}
    (tmp_path / "registry").mkdir()
    (tmp_path / "registry/key-lookup.csv").write_text("edited\n")
    result = local_config.pull(tmp_path)
    assert result.written == ["registry/helias.local.yaml"]
    assert result.conflicts == ["registry/key-lookup.csv"]
    assert (tmp_path / "registry/key-lookup.csv").read_text() == "edited\n"
    forced = local_config.pull(tmp_path, force=True)
    assert forced.written == ["registry/key-lookup.csv"]
    assert (tmp_path / "registry/key-lookup.csv.bak").read_text() == "edited\n"


def test_pull_refuses_paths_outside_infra(tmp_path: Path, stored: dict[str, str]) -> None:
    stored["../escape.txt"] = "x"
    with pytest.raises(ValueError, match="outside infra"):
        local_config.pull(tmp_path)
