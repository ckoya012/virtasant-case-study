"""AWS CUR 2.0 (Data Exports) -> raw.aws_cur.

The Data Export writes Parquet straight into the landing bucket, already in its
final place (that's the native, no-Lambda part). Each delivery rewrites the whole
billing period and ends with a manifest:

    landing/aws/cur/<export>/data/BILLING_PERIOD=2026-12/<export>-00001.snappy.parquet
    landing/aws/cur/<export>/metadata/BILLING_PERIOD=2026-12/<export>-Manifest.json

The S3 event for the manifest triggers this loader, which replaces that billing
period in raw.aws_cur. CUR carries its own schema (hundreds of columns, including
maps such as resource_tags); new columns are added to the table as they appear.
"""

import json
import re
from typing import Final
from urllib.parse import unquote_plus

import boto3
import pyarrow as pa
import pyarrow.parquet as pq
from pyarrow import fs

from helias_collectors import lake, state

TABLE: Final = "aws_cur"
PERIOD_RE: Final = re.compile(r"BILLING_PERIOD=(\d{4}-\d{2})")
CUR_PREFIX: Final = "aws/cur/"
LOADED: Final = "aws_cur_manifests"  # state: billing period -> the manifest (key + ETag) last loaded


def _data_files(bucket: str, manifest_key: str) -> list[str]:
    """Parquet files of the delivery: from the manifest, else everything under data/<period>/."""
    s3 = boto3.client("s3")
    manifest = json.loads(s3.get_object(Bucket=bucket, Key=manifest_key)["Body"].read())
    if files := manifest.get("dataFiles"):
        return [f.removeprefix(f"s3://{bucket}/") for f in files]
    prefix = manifest_key.replace("/metadata/", "/data/").rsplit("/", 1)[0] + "/"
    pages = s3.get_paginator("list_objects_v2").paginate(Bucket=bucket, Prefix=prefix)
    return [o["Key"] for p in pages for o in p.get("Contents", []) if o["Key"].endswith(".parquet")]


def load(bucket: str, manifest_key: str) -> int:
    if not (m := PERIOD_RE.search(manifest_key)):
        return 0
    period = m.group(1)
    files = _data_files(bucket, manifest_key)
    if not files:
        return 0

    s3fs = fs.S3FileSystem(region=lake.REGION)
    data = pa.concat_tables(
        [pq.read_table(f"{bucket}/{key}", filesystem=s3fs) for key in files], promote_options="permissive"
    )
    rows = lake.replace_period(TABLE, data, period, manifest_key)
    etag = boto3.client("s3").head_object(Bucket=bucket, Key=manifest_key)["ETag"]
    loaded = state.load(LOADED)
    loaded[period] = {"key": manifest_key, "etag": etag, "at": lake.now().isoformat()}
    state.save(LOADED, loaded)
    return rows


def sweep() -> int:
    """Load the newest manifest of every billing period that isn't loaded yet: catches S3
    events that failed or never arrived (runs hourly; event loads stay the fast path)."""
    s3 = boto3.client("s3")
    newest: dict[str, dict] = {}
    for page in s3.get_paginator("list_objects_v2").paginate(Bucket=lake.LANDING_BUCKET, Prefix=CUR_PREFIX):
        for obj in page.get("Contents", []):
            if obj["Key"].endswith("Manifest.json") and (m := PERIOD_RE.search(obj["Key"])):
                best = newest.get(m.group(1))
                if best is None or obj["LastModified"] > best["LastModified"]:
                    newest[m.group(1)] = obj
    loaded = state.load(LOADED)
    return sum(
        load(lake.LANDING_BUCKET, obj["Key"])
        for period, obj in sorted(newest.items())
        if (loaded.get(period) or {}).get("etag") != obj["ETag"]
    )


def handle_s3_event(event: dict) -> int:
    loaded = 0
    for record in event.get("Records", []):
        key = unquote_plus(record["s3"]["object"]["key"])
        if key.endswith("Manifest.json"):
            loaded += load(record["s3"]["bucket"]["name"], key)
    return loaded
