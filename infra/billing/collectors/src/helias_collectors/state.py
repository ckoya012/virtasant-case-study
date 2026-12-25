"""Per-source run state in the landing bucket: what the last run saw.

Collectors re-read a rolling window every 5 minutes. When the provider's data
hasn't changed since the last run (same content hash), the run writes nothing,
so landing and Iceberg only grow when the provider publishes something new.
"""

import hashlib
import json
from typing import Any

import boto3
from botocore.exceptions import ClientError

from helias_collectors.lake import LANDING_BUCKET, STATE_PREFIX

type State = dict[str, Any]


def _key(source: str) -> str:
    return f"{STATE_PREFIX}{source}.json"


def load(source: str) -> State:
    try:
        body = boto3.client("s3").get_object(Bucket=LANDING_BUCKET, Key=_key(source))["Body"].read()
    except ClientError as err:
        if err.response["Error"]["Code"] in {"NoSuchKey", "404"}:
            return {}
        raise
    return json.loads(body)


def save(source: str, state: State) -> None:
    boto3.client("s3").put_object(Bucket=LANDING_BUCKET, Key=_key(source), Body=json.dumps(state).encode())


def digest(payload: object) -> str:
    return hashlib.sha256(json.dumps(payload, sort_keys=True, separators=(",", ":")).encode()).hexdigest()


def row_key(*parts: object) -> str:
    """Stable key for one provider row: the bucket start plus its dimension values."""
    return hashlib.sha256("|".join("" if p is None else str(p) for p in parts).encode()).hexdigest()[:32]
