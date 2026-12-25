"""Back up and restore this deployment's local-only files in AWS Secrets Manager.

The repository describes the (fictional) company; the real account identifiers live in
files git ignores. They are small text files, so all of them fit in one secret:

    registry/helias.local.yaml     real account identifiers, merged over helias.yaml
    registry/key-lookup.csv        every provider key ID issued (written by helias-*-keys)
    <project>/Pulumi.prod.yaml     per-stack config and the KMS-wrapped secrets data key

Secret helias/local-config (created by aws/components/local_config.py, value set here):
    {"format": 1, "pushed_at": "...", "files": {"registry/helias.local.yaml": "...", ...}}

The AWS CLI does the calls (same as helias.secrets), so AWS_PROFILE applies; it defaults
to helias-deployer, the profile the Pulumi backend and secrets provider use.
"""

import datetime as dt
import json
import os
import sys
from dataclasses import dataclass
from typing import TYPE_CHECKING, Final, Literal

from helias import secrets
from helias.registry import infra_root

if TYPE_CHECKING:
    from pathlib import Path

SECRET: Final = os.environ.get("HELIAS_LOCAL_CONFIG_SECRET", "helias/local-config")
DEFAULT_PROFILE: Final = "helias-deployer"
MAX_BYTES: Final = 60_000  # Secrets Manager allows 65,536 per secret value
FORMAT: Final = 1

type State = Literal["same", "local only", "remote only", "differs"]


def files(root: Path | None = None) -> dict[str, Path]:
    """The local-only files that exist now, by path relative to infra/."""
    base = root or infra_root()
    candidates = [base / "registry" / "helias.local.yaml", base / "registry" / "key-lookup.csv"]
    candidates += sorted(base.glob("*/Pulumi.prod.yaml"))
    return {str(p.relative_to(base)): p for p in candidates if p.is_file()}


def _env() -> None:
    os.environ.setdefault("AWS_PROFILE", DEFAULT_PROFILE)


def remote() -> dict[str, str]:
    """The files in the secret ({} if it has no value yet)."""
    _env()
    if not secrets.has_value(SECRET):
        return {}
    payload = json.loads(secrets.get(SECRET))
    if payload.get("format") != FORMAT:
        raise ValueError(f"{SECRET}: unknown format {payload.get('format')!r}")
    return dict(payload["files"])


def push(root: Path | None = None) -> list[str]:
    """Store every local-only file in the secret, replacing its value. Returns the paths."""
    _env()
    local = {rel: p.read_text() for rel, p in files(root).items()}
    body = json.dumps(
        {"format": FORMAT, "pushed_at": dt.datetime.now(dt.UTC).isoformat(timespec="seconds"), "files": local},
        indent=1,
        sort_keys=True,
    )
    if len(body.encode()) > MAX_BYTES:
        raise ValueError(f"{len(body.encode())} bytes is over the {MAX_BYTES}-byte budget for {SECRET}")
    secrets.put(SECRET, body)
    return sorted(local)


def compare(root: Path | None = None) -> dict[str, State]:
    base = root or infra_root()
    local = {rel: p.read_text() for rel, p in files(base).items()}
    stored = remote()
    out: dict[str, State] = {}
    for rel in sorted(set(local) | set(stored)):
        if rel not in stored:
            out[rel] = "local only"
        elif rel not in local:
            out[rel] = "remote only"
        else:
            out[rel] = "same" if local[rel] == stored[rel] else "differs"
    return out


@dataclass(frozen=True, slots=True)
class PullResult:
    written: list[str]
    unchanged: list[str]
    conflicts: list[str]  # differ locally and weren't overwritten (use force)


def pull(root: Path | None = None, *, force: bool = False) -> PullResult:
    """Write the stored files under infra/. A local file that differs is kept unless force,
    in which case it is saved as <file>.bak first."""
    base = root or infra_root()
    written, unchanged, conflicts = [], [], []
    for rel, content in sorted(remote().items()):
        target = (base / rel).resolve()
        if base.resolve() not in target.parents:
            raise ValueError(f"{SECRET}: refusing to write outside infra/: {rel}")
        if target.is_file():
            current = target.read_text()
            if current == content:
                unchanged.append(rel)
                continue
            if not force:
                conflicts.append(rel)
                continue
            target.with_name(target.name + ".bak").write_text(current)
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content)
        target.chmod(0o600)
        written.append(rel)
    return PullResult(written=written, unchanged=unchanged, conflicts=conflicts)


def push_after_change(what: str) -> None:
    """Best-effort push after a local-only file changed (e.g. a new key in key-lookup.csv).
    HELIAS_LOCAL_CONFIG_AUTOPUSH=0 turns it off; a failure only warns."""
    if os.environ.get("HELIAS_LOCAL_CONFIG_AUTOPUSH", "1") == "0":
        return
    try:
        push()
        sys.stderr.write(f"{what}: backed up to Secrets Manager {SECRET}\n")
    except Exception as err:
        sys.stderr.write(
            f"warning: {what} changed but the backup to {SECRET} failed ({err}); run helias-local-config push\n"
        )
