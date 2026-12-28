"""Sample rows for the "Every table" section: up to 100 from each landing dataset and each table.

    AWS_PROFILE=... uv run --no-project --with boto3,pyarrow python infographic/scripts/samples.py

Reads the live lake and writes src/data/samples.json, which is inlined into the page. So:
  - only the columns named here are read; nothing with account details, emails or raw payloads
  - every key, account, project and resource id becomes a stand-in (key-01, id-001) that is the
    same in every table, so joins still show
  - rows of the team that has a working key but isn't in the registry (not part of Helias) are left out
  - scan() refuses to write a file that still holds anything shaped like a real identifier
Rows are the newest up to DAY, a settled day, with one Azure line (the page's example) pinned first
in every table it passes through.
"""

import gzip
import io
import json
import re
import sys
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import boto3
import pyarrow.parquet as pq

DAY = "2026-12-24"
LIMIT = 100
OUT = Path(__file__).parent.parent / "src/data/samples.json"
CATALOG = '"s3tablescatalog/helias-billing"'
D = f"DATE '{DAY}'"
AI_GCP = "(service_description = 'Vertex AI' OR service_description LIKE '%Gemini%')"
AI_AWS = "(line_item_product_code LIKE 'AmazonBedrock%' OR product_servicecode LIKE 'AmazonBedrock%' OR lower(coalesce(element_at(product, 'product_name'), '')) LIKE '%bedrock%')"
PIN_APP = "app_short_name = 'sketch-gen' AND model = 'gpt-4.1-mini'"
NOT_T = "lower(coalesce(team, '')) NOT LIKE '%__OUTSIDE__%'"
DIMS = "lower(coalesce({c}, '')) NOT LIKE '%__OUTSIDE__%'"

# name: (columns, where, order by, the pinned row)
T: dict[str, tuple[str, str, str, str]] = {
    "bronze.openai_costs": ("bucket_start, project_name, api_key_id, line_item, token_type, quantity, quantity_unit, amount, list_amount, currency, _row_key, _source", f"CAST(bucket_start AS date) <= {D} AND lower(project_name) NOT LIKE '%__OUTSIDE__%'", "CAST(bucket_start AS date) DESC, quantity DESC", "false"),
    "bronze.openai_usage": ("bucket_start, endpoint, project_id, api_key_id, model, input_tokens, input_cached_tokens, output_tokens, num_model_requests, _row_key, _source", f"CAST(bucket_start AS date) <= {D} AND api_key_id NOT IN (SELECT key_id FROM {CATALOG}.silver.dim_key WHERE team = '__OUTSIDE__')", "bucket_start DESC, input_tokens DESC", "false"),
    "bronze.anthropic_cost": ("bucket_start, workspace_id, api_key_id, model, amount, list_amount, currency, requests, _row_key, _source", f"CAST(bucket_start AS date) <= {D}", "bucket_start DESC, amount DESC", "false"),
    "bronze.anthropic_usage": ("bucket_start, workspace_id, api_key_id, model, uncached_input_tokens, cache_read_input_tokens, output_tokens, requests, _row_key, _source", f"CAST(bucket_start AS date) <= {D}", "bucket_start DESC, output_tokens DESC", "false"),
    "bronze.gcp_billing": ("usage_start_time, service_description, sku_description, project_name, json_extract_scalar(labels, '$[\"app-id\"]') AS label_app_id, usage_amount, usage_unit, cost, credits_amount, currency, invoice_month, _row_key, _source", f"CAST(usage_start_time AS date) <= {D} AND {AI_GCP}", "CAST(usage_start_time AS date) DESC, cost DESC", "false"),
    "bronze.azure_costs": ("chargeperiodstart, servicename, x_skumetername, resourcename, json_extract_scalar(tags, '$[\"app-id\"]') AS tag_app_id, consumedquantity, consumedunit, billedcost, listcost, billingcurrency, billing_period, _source", f"CAST(chargeperiodstart AS date) <= {D} AND servicecategory = 'AI and Machine Learning'", "chargeperiodstart DESC, CAST(billedcost AS double) DESC", f"CAST(chargeperiodstart AS date) = {D} AND tags LIKE '%app3102%' AND x_skumetername = 'gpt 4.1 mini Inp glbl Tokens'"),
    "bronze.aws_cur": ("line_item_usage_start_date, line_item_usage_type, element_at(product, 'model') AS product_model, line_item_resource_id, line_item_usage_amount, pricing_unit, line_item_unblended_rate, line_item_unblended_cost, line_item_currency_code, billing_period, _source", f"CAST(line_item_usage_start_date AS date) <= {D} AND {AI_AWS}", "CAST(line_item_usage_start_date AS date) DESC, line_item_unblended_cost DESC", "false"),
    "bronze.fx_rates": ("rate_date, currency, units_per_usd, series, source, _source", f"rate_date <= {D}", "rate_date DESC, currency", f"rate_date = {D} AND currency = 'CAD'"),
    "bronze.registry_snapshots": ("observed_at, object_key, length(content) AS content_characters, _ingested_at", "true", "observed_at DESC", "false"),
    "silver.cost_line": ("line_id, usage_date, provider, team, app_short_name, model_raw, model, token_type, usage_quantity, usage_unit, tokens, cost, currency, units_per_usd, cost_usd, list_cost_usd, attribution, key_id, scope_id, resource_id, bronze_table, bronze_row_key", f"usage_date <= {D} AND {NOT_T}", "usage_date DESC, cost_usd DESC", f"usage_date = {D} AND provider = 'azure-openai' AND {PIN_APP} AND token_type = 'input'"),
    "silver.usage_line": ("line_id, usage_date, provider, team, app_short_name, model_raw, model, input_tokens, cached_input_tokens, cache_write_tokens, output_tokens, requests, attribution, key_id, scope_id, bronze_table, bronze_row_key", f"usage_date <= {D} AND {NOT_T}", "usage_date DESC, output_tokens DESC", "false"),
    "silver.fx_daily": ("rate_date, currency, units_per_usd, published_date, carried_forward", f"rate_date <= {D}", "rate_date DESC, currency", f"rate_date = {D} AND currency = 'CAD'"),
    "silver.dim_team_env": ("team_env, team_name, env, cost_center, department_name, sub_department_name, monthly_budget_usd, valid_from, valid_to", NOT_T, "team_env, valid_from", "team_env = 'trend-studio--prod' AND valid_to IS NULL"),
    "silver.dim_app": ("app_id, short_name, app_name, team, cost_center, valid_from, valid_to", NOT_T, "app_id, valid_from", "short_name = 'sketch-gen' AND valid_to IS NULL"),
    "silver.dim_scope": ("platform, scope_type, scope_id, team_env, app_id, valid_from, valid_to", DIMS.format(c="team_env"), "platform, team_env, scope_type, valid_from", "platform = 'azure' AND app_id = 'app3102' AND valid_to IS NULL"),
    "silver.dim_key": ("provider, key_id, key_name, app_id, short_name, team, cost_center, env, valid_from, valid_to", NOT_T, "provider, key_name", "false"),
    "silver.dim_model": ("alias, model, vendor, family", "true", "model, alias", "alias = 'gpt-4.1-mini'"),
    "gold.spend_daily": ("usage_date, channel, team, department, app_short_name, model, token_type, attribution, cost_usd, list_cost_usd, discount_usd, tokens, line_count, grain_key", f"usage_date <= {D} AND {NOT_T}", "usage_date DESC, cost_usd DESC", f"usage_date = {D} AND channel = 'azure-openai' AND {PIN_APP} AND token_type = 'input'"),
    "gold.usage_daily": ("usage_date, channel, team, department, app_short_name, model, input_tokens, cached_input_tokens, cache_write_tokens, output_tokens, total_tokens, requests, grain_key", f"usage_date <= {D} AND {NOT_T}", "usage_date DESC, total_tokens DESC", "false"),
    "gold.spend_monthly": ("usage_month, channel, team, app_short_name, model, status, spend_usd, prev_spend_usd, tokens, prev_tokens, volume_usd, price_usd, new_usd, stopped_usd, other_usd, grain_key", f"usage_month <= {D} AND {NOT_T}", "usage_month DESC, spend_usd DESC", f"usage_month = DATE '2026-12-01' AND channel = 'azure-openai' AND {PIN_APP}"),
    "gold.model_unit_cost_daily": ("usage_date, channel, channel_type, model, model_vendor, cost_usd, tokens, requests, usd_per_mtok, input_usd_per_mtok, output_usd_per_mtok, usd_per_request, grain_key", f"usage_date <= {D}", "usage_date DESC, cost_usd DESC", f"usage_date = {D} AND channel = 'azure-openai' AND model = 'gpt-4.1-mini'"),
    "gold.budget_monthly": ("usage_month, team, env, department, cost_center, budget_usd, spend_usd, forecast_usd, spend_pct_of_budget, days_elapsed, days_in_month, grain_key", NOT_T, "usage_month DESC, spend_usd DESC", "usage_month = DATE '2026-12-01' AND team_env = 'trend-studio--prod'"),
    "gold.reconciliation_daily": ("usage_date, channel, team_env, model, metric, usage_api_value, billing_value, delta, delta_pct, status, cost_usd, grain_key", f"usage_date <= {D} AND {DIMS.format(c='team_env')}", "usage_date DESC, channel, usage_api_value DESC", "false"),
    "gold.dq_results": ("run_at, check_name, scope, status, observed, expected", "true", "run_at DESC, check_name", "false"),
    "gold.pipeline_health": ("checked_at, source, kind, last_commit_at, age_hours, sla_hours, status", "true", "checked_at DESC, source", "false"),
    "gold.month_close": ("usage_month, closed_at, team_env, cost_center, channel, spend_usd, list_spend_usd, line_count", DIMS.format(c="team_env"), "usage_month DESC, spend_usd DESC", "false"),
    "gold.restatements": ("detected_at, usage_month, team_env, channel, closed_usd, current_usd, delta_usd, delta_pct", DIMS.format(c="team_env"), "detected_at DESC", "false"),
}  # fmt: skip
AI_ONLY = {"bronze.gcp_billing", "bronze.azure_costs", "bronze.aws_cur"}
IDS = {
    "api_key_id": "key",
    "key_id": "key",
    "scope_id": "id",
    "resource_id": "id",
    "project_id": "id",
    "workspace_id": "id",
    "resourcename": "id",
    "line_item_resource_id": "id",
    "ResourceName": "id",
}
HASHES = {"_row_key", "bronze_row_key", "line_id", "grain_key"}
PATHS = {"_source", "bronze_source"}

session = boto3.Session(region_name="us-east-1")
athena, s3 = session.client("athena"), session.client("s3")
stand_ins: dict[str, str] = {}


def stand_in(value: str, kind: str) -> str:
    if value not in stand_ins:
        n = sum(v.startswith(f"{kind}-") for v in stand_ins.values()) + 1
        stand_ins[value] = f"{kind}-{n:03d}"
    return stand_ins[value]


def path(p: str) -> str:
    p = re.sub(r"[0-9A-F]{6}[-_][0-9A-F]{6}[-_][0-9A-F]{6}", "billing-account", p)
    p = re.sub(
        r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", "run-id", p
    )
    return re.sub(r"\d{12}", "account", p)


def cell(column: str, v: object) -> object:
    if v is None or v == "":
        return None
    if column in IDS:
        return stand_in(str(v), IDS[column])
    if column in HASHES:
        return str(v)[:10]
    if column in PATHS:
        return path(str(v))
    if isinstance(v, bool):
        return v
    s = str(v)
    if re.fullmatch(r"-?\d+(\.\d+)?([eE]-?\d+)?", s) and not re.fullmatch(r"\d{6}", s):
        n = (
            round(float(s), 6)
            if abs(float(s)) >= 1
            else float(f"{round(float(s), 12):.6g}")
        )
        return int(n) if n == int(n) else n
    return (
        re.sub(r"(:\d\d)\.\d+", r"\1", s)
        .replace(" 00:00:00 UTC", "")
        .replace(" 00:00:00", "")
    )


def query(sql: str) -> tuple[list[str], list[list[str | None]]]:
    qid = athena.start_query_execution(QueryString=sql, WorkGroup="helias-billing")[
        "QueryExecutionId"
    ]
    while (
        st := athena.get_query_execution(QueryExecutionId=qid)["QueryExecution"][
            "Status"
        ]
    )["State"] in ("QUEUED", "RUNNING"):
        time.sleep(0.4)
    if st["State"] != "SUCCEEDED":
        raise RuntimeError(f"{st.get('StateChangeReason')}\n{sql[:300]}")
    rows = [
        [c.get("VarCharValue") for c in r["Data"]]
        for r in athena.get_query_results(QueryExecutionId=qid)["ResultSet"]["Rows"]
    ]
    return rows[0], rows[1:]


def read_table(name: str) -> dict:
    cols, where, order, pin = T[name]
    where = where.replace("__OUTSIDE__", OUTSIDE)
    src = f"{CATALOG}.{name}"
    head, rows = query(
        f"SELECT {cols}, coalesce({pin}, false) AS pin_ FROM {src} WHERE {where} ORDER BY coalesce({pin}, false) DESC, {order} LIMIT {LIMIT}"
    )
    schema, table = name.split(".")
    _, [[total]] = query(f"SELECT count(*) FROM {src}")
    _, [[width]] = query(
        f"SELECT count(*) FROM {CATALOG}.information_schema.columns WHERE table_schema = '{schema}' AND table_name = '{table}'"
    )
    return {"head": head[:-1], "raw": rows, "total": int(total), "width": int(width)}


# --- landing: the original files -----------------------------------------------------


def body(key: str) -> bytes:
    b = s3.get_object(Bucket=BUCKET, Key=key)["Body"].read()
    return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b


def pick(d: dict, keys: list[str]) -> dict:
    return {k: d[k] for k in keys if d.get(k) not in (None, "", [], {})}


def openai(doc: list, keys: list[str]) -> list[dict]:
    return [
        {"start_time": b["start_time"], **pick(r, keys)}
        for b in doc
        for r in b.get("results") or b.get("result") or []
    ]


def scrub(v: object, key: str = "") -> object:
    if isinstance(v, dict):
        return {k: scrub(x, k) for k, x in v.items()}
    if isinstance(v, list):
        return [scrub(x, key) for x in v]
    return stand_in(v, IDS[key]) if key in IDS and isinstance(v, str) else v


def landing(prefix: str, only: str = "") -> tuple[list[dict], dict]:
    files = [
        o
        for p in s3.get_paginator("list_objects_v2").paginate(
            Bucket=BUCKET, Prefix=prefix
        )
        for o in p.get("Contents", [])
    ]
    data = [o for o in files if only in o["Key"]]
    # The fullest file of the day for JSON; the latest delivery of the month for exports.
    newest = max(
        data, key=lambda o: o["LastModified"] if only == ".parquet" else o["Size"]
    )
    return data, newest


DATASETS: dict[
    str, tuple[str, str]
] = {  # name: (prefix, what the file name must contain)
    "openai/costs": ("openai/costs/", "dt=2026-12-24"),
    "openai/usage": ("openai/usage_completions/", "dt=2026-12-24"),
    "anthropic/cost": ("anthropic/cost/", "dt=2026-12-24"),
    "anthropic/usage": ("anthropic/usage/", "dt=2026-12-24"),
    "gcp/billing": ("gcp/billing/", "dt=2026-12-26"),
    "azure/focus": ("azure/focus/", ".parquet"),
    "aws/cur": ("aws/cur/", ".parquet"),
    "fx/bank-of-canada": ("fx/bank-of-canada/", ".json"),
    "_dims": ("_dims/", "helias-dims"),
}
AZ = [
    "ChargePeriodStart",
    "ServiceName",
    "x_SkuMeterName",
    "ResourceName",
    "ConsumedQuantity",
    "ConsumedUnit",
    "BilledCost",
    "ListCost",
    "BillingCurrency",
]
CUR = [
    "line_item_usage_start_date",
    "line_item_product_code",
    "line_item_usage_type",
    "line_item_operation",
    "line_item_resource_id",
    "line_item_usage_amount",
    "pricing_unit",
    "line_item_unblended_rate",
    "line_item_unblended_cost",
    "line_item_currency_code",
]


def parquet(key: str, cols: list[str], day: str, keep: object, pin: object) -> dict:
    t = pq.read_table(io.BytesIO(body(key)))
    names = {c.lower(): c for c in t.column_names}
    extra = [names[c] for c in ("servicecategory", "tags") if c in names]
    use = [names[c.lower()] for c in cols]
    rows = [
        r
        for r in t.select(list(dict.fromkeys(use + extra))).to_pylist()
        if str(r[names[day.lower()]])[:10] <= DAY and keep(r)
    ]
    rows.sort(key=lambda r: str(r[names[day.lower()]]), reverse=True)
    rows.sort(key=lambda r: not pin(r))
    return {
        "head": use,
        "raw": [
            [*(None if r[c] is None else str(r[c]) for c in use), str(pin(r)).lower()]
            for r in rows[:LIMIT]
        ],
        "width": t.num_columns,
    }


def read_landing(name: str) -> dict:
    prefix, only = DATASETS[name]
    _files, newest = landing(prefix, only)
    count = len(
        landing(
            prefix.replace("usage_completions/", "usage_"),
            ".json" if name not in ("azure/focus", "aws/cur") else ".parquet",
        )[0]
    )
    key = newest["Key"]
    out = {"files": count, "file": path(key)}
    if name == "azure/focus":
        return out | parquet(
            key,
            AZ,
            "ChargePeriodStart",
            lambda r: r.get("ServiceCategory") == "AI and Machine Learning",
            lambda r: (
                str(r["ChargePeriodStart"])[:10] == DAY
                and "app3102" in str(r.get("Tags"))
                and r["x_SkuMeterName"] == "gpt 4.1 mini Inp glbl Tokens"
            ),
        )
    if name == "aws/cur":
        return out | parquet(
            key,
            CUR,
            "line_item_usage_start_date",
            lambda r: re.search("TokenCount|-tokens", r["line_item_usage_type"] or ""),
            lambda _: False,
        )
    doc = json.loads(body(key))
    if name == "openai/costs":
        rows = [
            r
            for r in openai(
                doc,
                [
                    "amount",
                    "list_amount",
                    "line_item",
                    "quantity",
                    "quantity_unit",
                    "project_name",
                    "api_key_id",
                ],
            )
            if OUTSIDE not in str(r).lower()
        ]
        rows.sort(key=lambda r: -(r.get("quantity") or 0))
    elif name == "openai/usage":
        rows = openai(
            doc,
            [
                "model",
                "api_key_id",
                "project_id",
                "input_tokens",
                "output_tokens",
                "input_cached_tokens",
                "num_model_requests",
            ],
        )
    elif name.startswith("anthropic"):
        rows = [
            {
                "starting_at": r["starting_at"],
                "group": pick(r["group"], ["model", "workspace_id", "api_key_id"]),
                **pick(r, ["cost", "usage", "requests"]),
            }
            if "group" in r
            else pick(
                r,
                ["starting_at", "model", "workspace_id", "api_key_id", "cost", "usage"],
            )
            for r in doc["data"]
        ]
    elif name == "gcp/billing":
        rows = [
            {
                "service": r["service"]["description"],
                "sku": r["sku"]["description"],
                "usage_start_time": r["usage_start_time"],
                "project": {"name": r["project"]["name"]},
                **pick(r, ["cost", "currency"]),
                "usage": pick(r["usage"], ["amount", "unit"]),
            }
            for r in doc
            if "Gemini" in r["service"]["description"]
            or r["service"]["description"] == "Vertex AI"
        ]
    elif name == "_dims":
        rows = [
            {
                "team_envs": pick(
                    r, ["team_env", "department", "cost_center", "monthly_budget_usd"]
                )
            }
            for r in doc["team_envs"]
            if OUTSIDE not in str(r).lower()
        ]
        rows += [
            {"apps": pick(r, ["app_id", "short_name", "team", "cost_center"])}
            for r in doc["apps"]
            if OUTSIDE not in str(r).lower()
        ]
    else:
        rows = [
            {day: rates}
            for day, rates in sorted(doc.items(), reverse=True)
            if day <= DAY
        ]
    return out | {"json": rows[:LIMIT]}


def scan(text: str) -> None:
    """Stop if anything left looks like a real identifier, or is one this run replaced."""
    shapes = r"[0-9A-F]{6}[-_][0-9A-F]{6}[-_][0-9A-F]{6}|(?<!\d)\d{12}(?!\d)|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}|arn:|/subscriptions/|\w@\w|\b(proj|key|apikey|wrkspc|org|user)_\w{6,}"
    found = {m.group(0)[:14] for m in re.finditer(shapes, text)} - {"key_center"}
    if OUTSIDE in text.lower():
        found.add("the team outside the registry")
    found |= {f"replaced {s}" for v, s in stand_ins.items() if len(v) > 5 and v in text}
    if found:
        sys.exit(f"not written, identifiers left: {sorted(found)[:20]}")


BUCKET = next(
    b["Name"]
    for b in s3.list_buckets()["Buckets"]
    if b["Name"].startswith("helias-billing-landing")
)
_, outside = query(
    f"SELECT DISTINCT team FROM {CATALOG}.silver.dim_key WHERE coalesce(valid_to, '') = '' AND team NOT IN (SELECT team FROM {CATALOG}.silver.dim_team_env)"
)
if len(outside) != 1:
    sys.exit(
        f"expected one team outside the registry, found {len(outside)}: check the filters"
    )
OUTSIDE = str(outside[0][0]).lower()
with ThreadPoolExecutor(12) as pool:
    reads = {n: pool.submit(read_landing, n) for n in DATASETS}
    tables = dict(zip(T, pool.map(read_table, T), strict=True))
    files = {n: r.result() for n, r in reads.items()}

result = {}
for name, t in {**{f"landing.{k}": v for k, v in files.items()}, **tables}.items():
    if "raw" in t:
        rows = t.pop("raw")
        t["pinned"] = sum(r[-1] == "true" for r in rows)
        t["rows"] = [
            [cell(c, v) for c, v in zip(t["head"], r, strict=False)] for r in rows
        ]
    if (
        "json" in t
    ):  # stand-ins are numbered here, in one thread, so a rerun gives the same ones
        t["json"] = [json.dumps(scrub(r), ensure_ascii=False) for r in t["json"]]
    if name in AI_ONLY:
        t["ai"] = True
    result[name] = t
    print(
        f"{name:32} {len(t.get('rows', t.get('json', []))):4} shown  {t.get('total', t.get('files')):>7} total  pinned {t.get('pinned', '-')}"
    )
text = json.dumps(result, ensure_ascii=False, separators=(",", ":"))
scan(text)
OUT.write_text(text + "\n")
print(f"{OUT.name}: {len(text) / 1024:.0f} KB")
