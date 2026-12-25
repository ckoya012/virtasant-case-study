"""One run at a time per collector: a lock object in the landing bucket.

Iceberg lets two appends commit side by side, so two overlapping runs of the same
collector (EventBridge Scheduler is at least once; a manual invoke can overlap a
scheduled one) would both insert the same new rows. Reserved concurrency would
prevent it, but this account's Lambda limit (10) leaves none to reserve.

    _locks/<collector>.json   created with If-None-Match: * (atomic: one creator wins)

A lock older than STALE_AFTER (the Lambda timeout plus margin) belongs to a run
that died; it is taken over with If-Match on its ETag, so only one run can.
"""

import json
import time
import uuid
from contextlib import contextmanager
from typing import TYPE_CHECKING, Final

import boto3
from botocore.exceptions import ClientError

from helias_collectors.lake import LANDING_BUCKET, LOCK_PREFIX

if TYPE_CHECKING:
    from collections.abc import Generator

STALE_AFTER: Final = 660  # seconds; the collector Lambdas time out at 600
POLL: Final = 5


class LockBusyError(Exception):
    """Another run of this collector holds the lock."""


def _key(name: str) -> str:
    return f"{LOCK_PREFIX}{name}.json"


def _acquire(name: str, token: str) -> bool:
    s3, key = boto3.client("s3"), _key(name)
    body = json.dumps({"token": token, "at": time.time()}).encode()
    try:
        s3.put_object(Bucket=LANDING_BUCKET, Key=key, Body=body, IfNoneMatch="*")
        return True
    except ClientError as err:
        if err.response["Error"]["Code"] not in {"PreconditionFailed", "ConditionalRequestConflict"}:
            raise
    try:
        held = s3.head_object(Bucket=LANDING_BUCKET, Key=key)
    except ClientError:
        return False  # released in between; the caller retries
    if time.time() - held["LastModified"].timestamp() < STALE_AFTER:
        return False
    try:
        s3.put_object(Bucket=LANDING_BUCKET, Key=key, Body=body, IfMatch=held["ETag"])
        return True
    except ClientError:
        return False  # another run took over the stale lock first


def _release(name: str, token: str) -> None:
    s3, key = boto3.client("s3"), _key(name)
    try:
        held = s3.get_object(Bucket=LANDING_BUCKET, Key=key)
        if json.loads(held["Body"].read()).get("token") == token:
            s3.delete_object(Bucket=LANDING_BUCKET, Key=key, IfMatch=held["ETag"])
    except ClientError:
        pass  # already gone or taken over; nothing of ours to release


@contextmanager
def exclusive(name: str, *, wait: float = 0) -> Generator[None]:
    """Hold the collector's lock for the block; wait up to `wait` seconds, else raise LockBusyError."""
    token, deadline = uuid.uuid4().hex, time.monotonic() + wait
    while not _acquire(name, token):
        if time.monotonic() >= deadline:
            raise LockBusyError(name)
        time.sleep(POLL)
    try:
        yield
    finally:
        _release(name, token)
