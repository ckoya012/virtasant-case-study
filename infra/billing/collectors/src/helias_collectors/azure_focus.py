"""Azure: Cost Management FOCUS export (Blob Storage) -> raw.azure_costs.

The export (azure/components/cost_export.py) writes month to date once a day,
replacing the month's previous report, then a manifest:

    billing-exports/focus/<export>/<YYYYMMDD-YYYYMMDD>/<run-id>/part_*.snappy.parquet
    billing-exports/focus/<export>/<YYYYMMDD-YYYYMMDD>/<run-id>/manifest.json

Event Grid posts BlobCreated for the manifest to this Lambda's function URL
within seconds. Event Grid wants an answer within 30 s, so the webhook call only
checks the code, queues an async invoke of this same function and returns 200.
The async invoke copies the Parquet parts to landing and replaces that billing
period in raw.azure_costs. FOCUS carries its own schema; new columns are added.

Manual replay or backfill: invoke with {"manifests": ["focus/.../manifest.json"]}.
"""

import hmac
import io
import json
import os
from email.utils import parsedate_to_datetime
from functools import cache
from typing import TYPE_CHECKING, Any, Final
from xml.etree import ElementTree

import boto3
import pyarrow as pa
import pyarrow.parquet as pq
import requests

from helias_collectors import lake, secrets, state

if TYPE_CHECKING:
    from datetime import datetime

TABLE: Final = "azure_costs"
SECRET: Final = os.environ.get("AZURE_SECRET", "collectors/azure-billing")
CONTAINER_URL: Final = os.environ.get("AZURE_CONTAINER_URL", "").rstrip("/")  # https://<acct>.blob.core.windows.net/<c>
TIMEOUT: Final = 120
LOADED: Final = "azure_manifests"  # state: export folder (export/date range) -> manifest last loaded

type Json = dict[str, Any]


@cache
def _secret() -> Json:
    """{"sas": "<read/list SAS for the container>", "webhook_code": "<shared code in the Event Grid URL>"}."""
    return json.loads(secrets.get(SECRET))


def _blob(name: str) -> bytes:
    resp = requests.get(f"{CONTAINER_URL}/{name}?{_secret()['sas']}", timeout=TIMEOUT)
    resp.raise_for_status()
    return resp.content


def _blob_name(url_or_name: str) -> str:
    """Event Grid gives the full blob URL; manual replays may give the name inside the container."""
    return url_or_name.removeprefix(f"{CONTAINER_URL}/").split("?", 1)[0]


def load(manifest_name: str) -> int:
    manifest: Json = json.loads(_blob(manifest_name))
    run = manifest.get("runInfo", {})
    period = str(run.get("startDate", ""))[:7]  # month to date: the run starts on the 1st
    if not period:
        raise ValueError(f"{manifest_name}: manifest has no runInfo.startDate")
    folder = manifest_name.rsplit("/", 1)[0]
    landing = f"azure/{folder}"
    s3 = boto3.client("s3")
    s3.put_object(Bucket=lake.LANDING_BUCKET, Key=f"{landing}/manifest.json", Body=json.dumps(manifest).encode())

    parts: list[pa.Table] = []
    for blob in manifest.get("blobs", []):
        name = blob["blobName"]
        body = _blob(name)
        s3.put_object(Bucket=lake.LANDING_BUCKET, Key=f"azure/{name}", Body=body)
        parts.append(pq.read_table(io.BytesIO(body)))
    if not parts:
        return 0
    data = pa.concat_tables(parts, promote_options="permissive")
    rows = lake.replace_period(TABLE, data, period, f"{landing}/manifest.json")
    loaded = state.load(LOADED)
    loaded[_folder(manifest_name)] = {"blob": manifest_name, "at": lake.now().isoformat()}
    state.save(LOADED, loaded)
    return rows


def _folder(manifest_name: str) -> str:
    """focus/<export>/<YYYYMMDD-YYYYMMDD>/<run>/manifest.json -> focus/<export>/<YYYYMMDD-YYYYMMDD>"""
    return manifest_name.rsplit("/", 2)[0]


def _list_manifests() -> list[tuple[str, str]]:
    """(blob name, Last-Modified) of every manifest in the container (List Blobs with the SAS)."""
    out: list[tuple[str, str]] = []
    marker = ""
    while True:
        resp = requests.get(
            f"{CONTAINER_URL}?restype=container&comp=list&prefix=focus/&marker={marker}&{_secret()['sas']}",
            timeout=TIMEOUT,
        )
        resp.raise_for_status()
        root = ElementTree.fromstring(resp.content)  # noqa: S314 - Azure's own response
        for blob in root.iter("Blob"):
            name = blob.findtext("Name") or ""
            if name.endswith("manifest.json"):
                out.append((name, blob.findtext("Properties/Last-Modified") or ""))
        if not (marker := root.findtext("NextMarker") or ""):
            return out


def sweep() -> int:
    """Load the newest run of every export folder that isn't loaded yet: catches Event Grid
    deliveries that failed or never arrived (runs hourly; the webhook stays the fast path)."""
    newest: dict[str, tuple[str, datetime]] = {}
    for name, modified in _list_manifests():
        when = parsedate_to_datetime(modified)
        folder = _folder(name)
        if folder not in newest or when > newest[folder][1]:
            newest[folder] = (name, when)
    loaded = state.load(LOADED)
    return sum(
        load(name) for folder, (name, _) in sorted(newest.items()) if (loaded.get(folder) or {}).get("blob") != name
    )


def _response(status: int, body: Json | None = None) -> Json:
    return {"statusCode": status, "headers": {"content-type": "application/json"}, "body": json.dumps(body or {})}


def load_all(manifests: list[str]) -> int:
    return sum(load(_blob_name(m)) for m in manifests)


def webhook(event: Json) -> Json:
    """A function URL request from Event Grid: the handshake, or BlobCreated notifications."""
    code = (event.get("queryStringParameters") or {}).get("code", "")
    if not hmac.compare_digest(code, _secret()["webhook_code"]):
        return _response(401)
    events: list[Json] = json.loads(event.get("body") or "[]")

    # Event Grid's handshake when the subscription is created or updated.
    if (event.get("headers") or {}).get("aeg-event-type") == "SubscriptionValidation":
        return _response(200, {"validationResponse": events[0]["data"]["validationCode"]})

    manifests = [
        e["data"]["url"]
        for e in events
        if e.get("eventType") == "Microsoft.Storage.BlobCreated" and e["data"]["url"].endswith("manifest.json")
    ]
    if manifests:
        boto3.client("lambda").invoke(
            FunctionName=os.environ["AWS_LAMBDA_FUNCTION_NAME"],
            InvocationType="Event",
            Payload=json.dumps({"manifests": manifests}).encode(),
        )
    return _response(200, {"queued": len(manifests)})
