"""Lambda entry points, one per function (set as the image CMD in billing/components/collectors.py)."""

import json
import logging
from collections.abc import Callable, Mapping
from typing import Any, Final

from helias_collectors import anthropic, aws_cur, azure_focus, fx, gcp_billing, lock, medallion, openai

log = logging.getLogger()
log.setLevel(logging.INFO)

type Event = Mapping[str, Any]


# Event-driven loads wait this long for a run in progress, then fail so Lambda's async retry redoes them.
LOAD_WAIT: Final = 300


def _run(name: str, steps: Mapping[str, Callable[[], int]], *, wait: float = 0) -> dict[str, int]:
    """Run each step under the collector's lock, logging rows written. One failing step
    doesn't stop the others. wait=0 (polling): if another run holds the lock, skip; the
    next run re-reads the same window. wait>0 (event loads): wait, then raise."""
    results: dict[str, int] = {}
    errors: list[str] = []
    try:
        with lock.exclusive(name, wait=wait):
            for step, fn in steps.items():
                try:
                    results[step] = fn()
                except Exception as err:
                    log.exception("%s.%s failed", name, step)
                    errors.append(f"{step}: {err}")
    except lock.LockBusyError:
        if wait:
            raise
        log.info(json.dumps({"collector": name, "skipped": "another run holds the lock"}))
        return results
    log.info(json.dumps({"collector": name, "rows_written": results, "errors": errors}))
    if errors:
        raise RuntimeError(f"{name}: {len(errors)} step(s) failed: {errors}")
    return results


def openai_handler(event: Event, context: object) -> dict[str, int]:
    return _run("openai", {"costs": openai.collect_costs, "usage": openai.collect_usage})


def anthropic_handler(event: Event, context: object) -> dict[str, int]:
    return _run("anthropic", {"cost": lambda: anthropic.collect("cost"), "usage": lambda: anthropic.collect("usage")})


def gcp_handler(event: Event, context: object) -> dict[str, int]:
    return _run("gcp", {"billing": gcp_billing.collect})


def fx_handler(event: Event, context: object) -> dict[str, int]:
    return _run("fx", {"rates": fx.collect})


def medallion_handler(event: Event, context: object) -> dict[str, int]:
    """Every 5 minutes: bronze -> silver -> gold. {"full": true} rebuilds every date, not the window."""
    return _run("medallion", {"tables": lambda: medallion.refresh(full=bool(event.get("full")))})


def azure_handler(event: Event, context: object) -> Mapping[str, Any]:
    """Event Grid webhook (function URL), or the async load it queues: {"manifests": [...]}."""
    if "manifests" in event:
        return _run("azure", {"focus": lambda: azure_focus.load_all(list(event["manifests"]))}, wait=LOAD_WAIT)
    return azure_focus.webhook(dict(event))


def aws_cur_handler(event: Event, context: object) -> dict[str, int]:
    return _run("aws_cur", {"load": lambda: aws_cur.handle_s3_event(dict(event))}, wait=LOAD_WAIT)
