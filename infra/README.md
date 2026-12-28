# Helias infrastructure (Pulumi, Python)

Each cloud and AI vendor is its own Pulumi project, with its own credentials. Every project has one stack, `prod`.

## Object storage

| Cloud | Directory | Resources                                                                         | Equivalent of an S3 bucket          |
| ----- | --------- | --------------------------------------------------------------------------------- | ----------------------------------- |
| AWS   | `aws/`    | S3 bucket, ownership controls, public access block, versioning, SSE-S3 encryption | S3 bucket                           |
| Azure | `azure/`  | Resource group, StorageV2 account, blob versioning, private blob container        | Storage account plus blob container |
| GCP   | `gcp/`    | Cloud Storage bucket with uniform access, public access prevention, versioning    | Cloud Storage bucket                |

All three buckets are private, versioned, and encrypted at rest. Bucket names get a random suffix so they are globally unique.

## AI vendors

| Vendor           | Directory    | Provider                                                                                                                           | Resources                                                    |
| ---------------- | ------------ | ---------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| OpenAI           | `openai/`    | OpenAI's official Terraform provider [`openai/openai`](https://registry.terraform.io/providers/openai/openai), bridged into Pulumi | Project                                                      |
| Anthropic        | `anthropic/` | Pulumi's official [`pulumi-anthropic`](https://github.com/pulumi/pulumi-anthropic)                                                 | Workspace                                                    |
| Google AI Studio | `gemini/`    | `pulumi-gcp`. AI Studio projects are GCP projects, and Gemini keys are GCP API keys.                                               | API key restricted to the Gemini API, plus the APIs it needs |

The OpenAI provider ships as a Terraform provider, so its Python SDK is generated locally into `openai/sdks/openai`. The `packages` entry in `openai/Pulumi.yaml` drives this. To regenerate the SDK, or move to a newer provider version, run `pulumi install`, or `pulumi package add terraform-provider openai/openai <version>`.

Both providers also manage much more than these starting resources:

- OpenAI: project service accounts, users, roles, rate limits, spend limits, and spend alerts
- Anthropic: workspace members and RBAC groups. Service accounts and workload identity federation also need an `ant auth login --scope org:admin` CLI profile, which the provider uses instead of an admin key. API keys can't be created through the API at all; create them in the Console, inside a Pulumi-managed workspace.

## Helias org structure

Every project also builds the sample Helias structure: company, department, sub-department, team, then one account, subscription or project per team and environment. One file, [`registry/helias.yaml`](registry/helias.yaml), lists the departments, sub-departments and teams, each team's cost center and monthly budget per env, and its apps: app ID, short name, the AI channels they use, Bedrock models, key rotation, and the date the current team took the app over. The shared `helias-infra` library in [`lib/`](lib/) loads it, builds every name and tag, and rejects names that would be invalid on any provider. Each project's `components/` turns it into resources. To print the tree, run `uv run helias-tree`.

The structure: Company → Department → Sub-department → Team, then **one env container per team** (`prod` only, to save project quota), with each app inside it. Helias is modelled on a global fashion retailer such as Inditex (Zara) or H&M: Digital & E-commerce, Design & Product, Supply Chain & Logistics, Stores, Marketing & Brand, Corporate and Technology, with 9 teams and 11 AI apps (product search, fit advisor, care bot, trend radar, sketch generator, demand AI, returns AI, store assist, copywriter, invoice AI, LLM gateway). OpenAI and Claude have no department or team layer. Google AI Studio reuses the GCP folders, but gets a project per app per env, because its bill stops at the project.

Names never carry the cost center: it changes, and you can't rename an AWS account or a GCP project ID. The cost center is a tag instead.

| Thing                            | Pattern                               | Example                                                                                  |
| -------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------- |
| Department, sub-department, team | `{slug}`                              | `ecommerce`, `online-store`, `storefront`                                                |
| Env container                    | `{team}--{env}`                       | `storefront--prod`                                                                       |
| App in an env                    | `{app-id}--{short-name}--{env}`       | `app2101--search--prod`                                                                  |
| API key                          | `{app-id}--{short-name}--{env}--{NN}` | `app2101--search--prod--01`                                                              |
| Globally unique names only       | `hl--{name}`                          | GCP project ID `hl--storefront--prod`, Foundry resource `hl--app1301--llm-gateway--prod` |

`--` splits the parts of every name, and single hyphens stay inside a part. The one exception is Bedrock inference profile names, which reject `--`, so they put `_` between the parts: `app2201_care-bot_prod_claude-haiku`.

Only two kinds of name must be unique across every customer of the provider, not just within Helias: GCP project IDs and Azure Foundry resource names (the name becomes a public subdomain). Those get the org prefix `org.prefix` (`hl`). Every other name, including GCP project display names, stays unprefixed. A prefix makes a clash unlikely but not impossible, so if `pulumi up` reports a GCP project ID or Foundry name as taken, change the prefix.

GCP project IDs cap at 30 characters, so apps on Gemini (whose project IDs are `hl--{app-id}--{short-name}--{env}`) need short names of 11 characters or fewer. The registry rejects anything longer.

Env containers are tagged `cost-center`, `team`, `env`. Everything belonging to an app is tagged `cost-center`, `app-id`, `env`.

What is deployed today (checked against each provider, December 2026):

| Provider                              | Company                    | Dept → sub-department → team                                                                                   | Env container                                                                                                                                                        | App                                                                                                                                                                                                        | API key                                                                                                |
| ------------------------------------- | -------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| AWS (`aws/`)                          | Organization root          | OUs named by slug (`ecommerce` → `customer-service` → `customer-care`), team OUs tagged `team` / `cost-center` | Account `customer-care--prod`, tagged `cost-center` / `team` / `env`; one per team (9)                                                                               | Resource group `app2201--care-bot--prod` and one tagged application inference profile per model: `app2201_care-bot_prod_claude-haiku`, `app2201_care-bot_prod_nova-micro`                                  | IAM user `app2201--care-bot--prod--01` with a Bedrock API key, allowed to call only the app's profiles |
| Azure (`azure/`)                      | MG `helias` (made by hand) | Management groups: id is the slug, display name the full name (`ecommerce` / "Digital & E-commerce")           | Subscription per team env with an Azure app; live: `ai-platform--prod`, `trend-studio--prod` (`storefront--prod`, `store-ops--prod` wait for the subscription quota) | Resource group `app1301--llm-gateway--prod` with Foundry resource `hl--app1301--llm-gateway--prod`, tagged; deployments `gpt-4.1-mini`, `text-embedding-3-small`, `text-embedding-3-large`                 | The Foundry resource's key1/key2. Azure keys can't be named                                            |
| GCP Vertex AI (`gcp/`)                | Organization (`org_id`)    | Folders named by slug                                                                                          | Project ID `hl--storefront--prod` (display name `storefront--prod`), labelled `cost-center` / `team` / `env`; one per team (9)                                       | Service account `app3101--trend-radar--prod` in the team env project; request labels `cost-center` / `app-id` / `env` on every call (`helias_vertex_request_labels`)                                       | API key `app3101--trend-radar--prod--01`, bound to the app's service account                           |
| Google AI Studio (`gcp/` + `gemini/`) | Same GCP organization      | Same GCP folders                                                                                               | none: the bill stops at the project                                                                                                                                  | One project per app per env, ID `hl--app2101--search--prod` (display `app2101--search--prod`), labelled `cost-center` / `app-id` / `env`; live for search, trend-radar, demand-ai, copywriter, llm-gateway | `app2101--search--prod--01` (key ID and display name)                                                  |
| OpenAI (`openai/`)                    | Organization               | none                                                                                                           | Project `storefront--prod`, hard spend limit, alerts at 50% and 80%                                                                                                  | Service account `app2101--search--prod`                                                                                                                                                                    | `app2101--search--prod--01`, created with `helias-openai-keys`                                         |
| Claude (`anthropic/`)                 | Organization               | none                                                                                                           | Workspace `customer-care--prod`, spend limit                                                                                                                         | Service account `app2201--care-bot--prod` (`service_account_profile`)                                                                                                                                      | `app2201--care-bot--prod--01`, created in the Console                                                  |

Every project exports `helias_key_lookup`: one row per key with the provider key ID (when Pulumi knows it), key name, app ID, short name, cost center, team, env and a `from` date (`owner_since`). These rows seed the lookup table that ties a bill to a team and cost center. When an app moves team, change its team and `owner_since` in the registry, close the old row's `to` date in the table, and keep the key.

Apps only get resources on the channels they use. Direct APIs only get env containers for teams with an app on that channel. The cloud trees include every team.

Switches in `registry/helias.yaml` (each is off until you set it, and the project logs a warning):

- `platforms.aws.create_accounts`: member accounts need a real email each and take 90 days to close. While it's off, `aws/` builds the organization and OUs only. Running `aws/` at all turns this account into an AWS Organization management account. Once tags appear, activate `cost-center`, `app-id` and `env` as cost allocation tags.
- `platforms.azure.billing_scope`: creating subscriptions needs an EA or MCA invoice-section scope. While it's null, `azure/` builds the management groups only.
- `platforms.gcp.org_id`: folders need a Google Cloud Organization. While it's null, `gcp/` and `gemini/` skip Helias entirely. Deploy `gcp/` before `gemini/`. The org (a Cloud Identity domain) and the billing accounts are set in `registry/helias.local.yaml`. The billing account links only 5 projects until Google raises its quota (requested), so `platforms.gcp.billed_projects` lists the 3 Helias projects that get billing; set it to null once the quota is raised. Budgets use the billing account's currency (CAD).
- `platforms.anthropic.service_account_profile`: run `ant auth login --scope org:admin --profile helias-admin`, then set it to `helias-admin`.

Two registry flags cover teams and apps that don't fit the default. `cloud_accounts: false` on a team gives it no AWS account and no GCP project (both quota-limited), only its OU, folder and management group. info-tech uses it, since its only app calls OpenAI and Claude directly. `dummy_traffic: false` on an app keeps the scheduled dummy traffic away from its keys: info-tech's spend-chat serves real traffic (the dashboard's data agent). Containers outside the team envs that still belong to an app (the Claude org's Default workspace, where the chat ran in development) are listed under `attribution_scopes` in `helias.local.yaml`, since their IDs are real.

## API keys and dummy traffic

Every direct-API key (OpenAI, Claude, Gemini; one per app per env) has a secret in AWS Secrets Manager named `{provider}/{key-name}`, e.g. `openai/app2101--search--prod--01`, tagged `cost-center` / `app-id` / `env`. Pulumi (`aws/components/dummy_traffic.py`) creates the secrets but never their values, so keys stay out of Pulumi state.

| Provider | Key created by                                                            | Value stored by                                                                                          |
| -------- | ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| OpenAI   | `uv run helias-openai-keys` (Admin API; the provider has no key resource) | the same command, with the AWS CLI                                                                       |
| Claude   | the Console (the API can't create keys)                                   | `aws secretsmanager put-secret-value --secret-id anthropic/<key-name> --secret-string file:///dev/stdin` |
| Gemini   | Pulumi, `gemini/`                                                         | the same CLI command, from `pulumi stack output helias_gemini_keys --show-secrets`                       |

The Lambda `llm-dummy-traffic` runs on the EventBridge schedule `dummy_traffic.schedule` (hourly). Each run, every key with a stored value calls `models_per_key_per_run` models from `dummy_traffic.models`, rotating so every key calls every model over a day, with prompts capped at `max_output_tokens`. Keys without a value are skipped. To run it now: `aws lambda invoke --function-name llm-dummy-traffic /dev/stdout`.

## Spend caps

Every team env container is capped at its team's `monthly_budget_usd`, and every API key that supports a limit at `key_spend_limit_usd`. Both are 10 in `registry/helias.yaml`. Claude ($4 per workspace) and Gemini ($3 per AI Studio project) are capped by hand, because neither cap has an API. Pulumi doesn't manage them, so change them in the Console or AI Studio, and keep this table in step.

| Provider     | Per container                                                                                                                                        | Per API key                                                                   | Hard stop?                                                                  |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| OpenAI       | Project hard spend limit $10, alerts at $5 and $8                                                                                                    | Key hard limit $10 (`ProjectApiKeySpendLimit`, key IDs from `key-lookup.csv`) | Yes, both                                                                   |
| AWS Bedrock  | Budget $10 per account; at 100% an automatic budget action attaches the `deny-bedrock-over-budget` SCP                                               | Same (one Bedrock app and key per account)                                    | Yes, a few hours late: AWS cost data lags                                   |
| Azure OpenAI | Foundry cost control `monthly-cap` blocks at $10 (preview, deployed as an ARM template); subscription budget $10                                     | Same (each Foundry resource's key1/key2 belong to one app)                    | Yes                                                                         |
| GCP / Gemini | Budget 10 (CAD, the billing currency) per billed project, alerts only. **AI Studio spend cap $3** on each of the 5 Gemini app projects (set by hand) | None: GCP keys have no spend limits                                           | Yes, through the AI Studio caps (experimental, about 10 minutes to enforce) |
| Claude       | **Workspace monthly spend limit $4** on each of the 6 workspaces (set by hand in the Console)                                                        | None: no per-key limits                                                       | Yes                                                                         |

OpenAI rejects a hard limit below any alert, and an alert too small for the current limit. Lowering `monthly_budget_usd` therefore needs the old alerts deleted first; Pulumi replaces them, but if an update fails, delete the project's alerts with the Admin API, run `pulumi refresh`, then `pulumi up`.

## Billing raw zone (`billing/`)

A separate Pulumi project for the data platform: every provider's usage and cost data lands here (no invoices), within minutes of the provider publishing it.

| Piece                                                           | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Landing bucket `helias-billing-landing-<account>`               | The provider's original files and API responses, gzipped, under `<provider>/<dataset>/dt=YYYY-MM-DD/`. CUR 2.0 lands under `aws/cur/` natively. `_state/` holds each collector's last content hash.                                                                                                                                                                                                                                                                                            |
| S3 Tables bucket `helias-billing`, namespace `raw`              | Iceberg tables (Parquet) written with PyIceberg through the S3 Tables Iceberg REST endpoint (SigV4)                                                                                                                                                                                                                                                                                                                                                                                            |
| `collect-openai`, `collect-anthropic`                           | Lambdas (container image: Python 3.14, PyIceberg, pyarrow) run every 5 minutes by EventBridge Scheduler. They re-read a rolling window, skip unchanged data, land the response, and upsert rows on a stable `_row_key`.                                                                                                                                                                                                                                                                        |
| `collect-gcp`                                                   | Every 5 minutes: reads rows newer than each table's `export_time` watermark from the Cloud Billing detailed exports (one `helias_billing` dataset per billing account: the admin project for the main account, `hl--ai-platform--prod` for the second; the console only offers projects billed to the account) into `bronze.gcp_billing`. Keyless: Workload Identity Federation exchanges the Lambda's AWS role for the `billing-reader` service account (`gcp/components/billing_reader.py`). |
| `load-aws-cur`                                                  | Triggered by the S3 event for each CUR manifest; replaces that billing period in `bronze.aws_cur`                                                                                                                                                                                                                                                                                                                                                                                              |
| `load-azure-focus`                                              | The Cost Management FOCUS export (`azure/components/cost_export.py`: billing profile scope, daily, Parquet, month to date) writes to the `billing-exports` container. Event Grid posts BlobCreated for its `manifest.json` to this Lambda's function URL (checked with a shared code); the Lambda queues an async copy of itself, which lands the Parquet and replaces that billing period in `bronze.azure_costs`. Replay: invoke with `{"manifests": ["focus/.../manifest.json"]}`.          |
| `collectors/azure-billing`                                      | Created and filled by Pulumi: read/list SAS for the container and the webhook code. The SAS runs `SAS_START`..`SAS_EXPIRY` in `billing/components/azure_focus.py`; move both and `pulumi up` to rotate.                                                                                                                                                                                                                                                                                        |
| `collectors/openai-admin-key`, `collectors/anthropic-admin-key` | Created by Pulumi; values set with `aws secretsmanager put-secret-value`                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `collect-fx`                                                    | Hourly: Bank of Canada daily rates (Valet API, CAD per USD, plus EUR and GBP crossed through CAD) into `bronze.fx_rates` as `units_per_usd`                                                                                                                                                                                                                                                                                                                                                    |
| `mock-traffic`                                                  | Hourly: the mock provider traffic rolled forward (`backfill.roll`): every bronze table's mock lines for yesterday and today, today scaled by how much of the UTC day has passed, plus any days a missed run left. One commit per table, under its collector's lock                                                                                                                                                                                                                             |
| Run lock `_locks/<collector>.json`                              | One run per collector at a time (S3 conditional writes, `helias_collectors/lock.py`). Polling runs skip when locked; CUR and Azure loads wait, then fail into Lambda's retry. Reserved concurrency isn't an option: the account's Lambda limit is 10 (increase requested).                                                                                                                                                                                                                     |

Bronze tables: `openai_costs`, `openai_usage`, `anthropic_cost`, `anthropic_usage`, `azure_costs` (FOCUS 1.0 columns as exported), `gcp_billing` (from Google's first export delivery), `aws_cur`, `fx_rates`. Every row has typed columns plus `raw` (original JSON), `_row_key`, `_ingested_at` and `_source` (landing file).

Upserts write only new rows and rows whose provider data (`raw`) changed, so re-reading a window adds no snapshot. Iceberg data files are Parquet with zstd (`write.parquet.compression-codec`, pinned in `lake.py`).

### Medallion tiers (landing → bronze → silver → gold)

| Tier    | Where                                                                                                                                               | What                                                                                                                                                                                                                                          | Written by                             |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Landing | S3 `helias-billing-landing-<account>`                                                                                                               | Provider originals, untouched; `_dims/*` (every version kept: the registry's history)                                                                                                                                                         | collectors, CUR, `pulumi up`, key CLIs |
| Bronze  | S3 Tables `bronze.*`, partitioned by month or billing period                                                                                        | Typed 1:1 with each provider + lineage; provider units as sent (Claude cents); `registry_snapshots`: every version of the reference data                                                                                                      | collectors                             |
| Silver  | `cost_line`, `usage_line` (partitioned by `usage_month`), `fx_daily`, `dim_*`                                                                       | Conformed lines: `line_id`, attribution **as of the usage day**, canonical model / vendor / family, token type, normalized tokens, billed and list cost in major units and USD, `invoice_month`, FX lineage, retired-key flag, bronze lineage | `refresh-medallion`                    |
| Gold    | `spend_daily`, `usage_daily`, `model_unit_cost_daily`, `budget_monthly`, `reconciliation_daily` (by `usage_month`); `dq_results`, `pipeline_health` | Business aggregates with a `grain_key`, as-of and `current_*` attribution                                                                                                                                                                     | `refresh-medallion`                    |

**One source catalog.** `collectors/src/helias_collectors/sources.py` lists every bronze table: partitioning, its silver SQL, freshness SLA and collector. The lake, the refresh, the checks and the alarms all read it. Adding a provider means a catalog entry, a collector, and one `sql/silver/<stem>.sql` file.

**Incremental by month.** Every 5 minutes `refresh-medallion` rebuilds exactly what changed:

- a source's months whose bronze partitions changed since the last processed snapshot (from Iceberg commit metadata, so late corrections to old months are caught);
- months from the earliest day the dated dimensions now map differently;
- months whose FX changed, and the current month when the day rolls over;
- everything, only when SQL, rules or contracts change.

An explicit restatement is `{"rebuild": {"months": ["2026-11"], "sources": ["openai_costs"]}}` (or `{"full": true}`). Every write is Athena `UNLOAD` → contract cast → one PyIceberg replace of the affected partitions (in silver, only that source's rows). History is never rewritten silently.

**Dated attribution** (`helias_collectors/history.py`). Each version of `_dims/helias-dims.json` (team envs, apps, scopes, model catalog) and `_dims/key-lookup.json` is a registry snapshot. `dim_team_env`, `dim_app` and `dim_scope` carry `valid_from` / `valid_to`. A change applies from the day it's observed, or from its `effective_from` (a team or app field in `helias.yaml`) to record a reorganisation or correction with its real date. Gold also carries `current_team_env` / `current_department` / `current_cost_center`. Keys are dated by their own `from` / `to`. The key CLIs publish `key-lookup.json` immediately, so no billing deploy is needed for new keys.

**Contracts** (`contracts.py`): exact columns, types and partitioning for silver and gold. A query that drifts fails the run. **Model catalog** (`registry/models.yaml`): canonical name, vendor and family per model, with aliases (`claude-haiku-4-5` = `claude-haiku-4.5`). Unknown models keep a normalized name and are flagged (`model_mapped`).

Attribution (`attribution`), first match wins: `api-key`; `resource-tag` / `resource-name` / `request-label` / `principal-tag` (carried on the line itself); `resource-id` (the app's own resource: Bedrock application inference profile, Foundry resource); `app-project`; `team-scope`; `unattributed`. `cost_usd = cost / units_per_usd` at the usage day's Bank of Canada rate (carried over weekends; USD = 1). Billed cost is the number of record. `list_cost_usd` / `discount_usd` show what was given away (OpenAI's complimentary tokens bill $0 at a non-zero list price).

**Data quality** runs [Great Expectations](https://greatexpectations.io) (`quality.py`) after every refresh that wrote gold, on the months it rebuilt. Each check is a set of expectations validated on a pandas frame: Athena sums for the cross-layer checks (no rows move), and the silver and gold rows of the rebuilt months, read from Iceberg, for the row checks. Every expectation appends one row to `gold.dq_results` (`scope` = frame.column, `observed` = unexpected rows, `expected` = rows checked), and failures and warnings go to CloudWatch (`DQFailures` is alarmed). A failure fails the refresh. The suites are plain data in `quality.expectations()`; `tests/test_quality.py` breaks each invariant once and checks that only its own check trips.

| Check                        | Frame                                        | Expectation                                                                                                                                          | Severity |
| ---------------------------- | -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `enrichment_conservation`    | staging vs silver, per source and month      | lines equal; billed and list cost within 1e-9                                                                                                        | fail     |
| `silver_gold_conservation`   | silver vs gold, per month                    | lines equal; USD, list USD, usage tokens within 1e-9                                                                                                 | fail     |
| `monthly_daily_conservation` | `spend_monthly` vs `spend_daily`, per month  | totals within 1e-9                                                                                                                                   | fail     |
| `drivers_exact`              | `gold.spend_monthly` rows                    | volume + price + new + stopped + other = change                                                                                                      | fail     |
| `line_id_unique`             | `silver.cost_line`, `silver.usage_line` rows | `line_id` unique                                                                                                                                     | fail     |
| `fx_coverage`                | `silver.cost_line` rows                      | `cost_usd` not null                                                                                                                                  | fail     |
| `valid_values`               | silver rows                                  | channel, attribution and token type in their sets; currency `^[A-Z]{3}$`; team env `{team}--{env}`; app id `app` + 4 digits; tokens and requests ≥ 0 | fail     |
| `unmapped_models`            | silver rows                                  | `model_mapped` is true                                                                                                                               | warn     |
| `attribution_coverage`       | share of spend with no app, per month        | at most 10%                                                                                                                                          | warn     |
| `reconciliation`             | settled `gold.reconciliation_daily` rows     | status `match`                                                                                                                                       | warn     |

Great Expectations is imported on first use (about 2 s), so only `refresh-medallion` pays for it; progress bars and usage statistics are off.

**Operations.**

- **Alarms** (`components/alerts.py`, emailed to registry `alerts.ops` via SNS; confirm the subscription once): Lambda errors, the dead-letter queue `helias-billing-dlq`, `DQFailures`, per-source data age against its SLA, per-collector heartbeat, and Azure SAS expiry. The freshness metrics come from `monitor.py` on every refresh (no Athena), and missing data counts as breaching.
- **Sweeps:** CUR and Azure loads are event-driven, with an hourly sweep (`{"sweep": true}`) that loads any manifest not loaded yet. Failed async loads go to the dead-letter queue after 2 retries.
- **Lifecycle:** landing keeps every version of originals and `_dims/`; `_state/` and `_locks/` keep 7 days of old versions.

Bronze sync rules: OpenAI and Claude windows are re-read from UTC midnight 7 days back. Rows the provider no longer returns inside the window are deleted (an empty read never deletes). GCP rows are keyed on content plus occurrence. CUR and Azure replace their billing period per delivery; Azure also exports last month monthly (`helias-focus-lastmonth`). Bedrock includes Marketplace models.

Cost allocation tags `app-id`, `cost-center`, `env`, `team` (+ `accountTag/`, `iamPrincipal/app-id`) are activated (`billing/components/cur_export.py`). AWS applies them to CUR going forward only, which is why Bedrock is attributed by inference profile ARN.

Deploy with `BUILDX_NO_DEFAULT_ATTESTATIONS=1` set: Lambda only accepts single-platform Docker v2 images, without attestations.

Outside Pulumi (one-time, Pulumi can't do these):

- `az provider register -n Microsoft.CostManagementExports` and `-n Microsoft.EventGrid` in the storage subscription.
- Turn on the GCP Cloud Billing **Detailed usage cost** export for each billing account (Console → Billing → Billing export) to that account's `helias_billing` dataset (see `platforms.gcp.billing_export_projects`). Cloud Billing has no API for it.
- Enable AWS outbound web identity federation once on the billing account (`aws iam enable-outbound-web-identity-federation`), then set `awsStsIssuer` (from `aws iam get-outbound-web-identity-federation-info`) and `dashboardRoleArn` in `anthropic/Pulumi.prod.yaml`: the dashboard chat's keyless Claude access (`anthropic/components/federation.py`).
- Run an export now instead of waiting for the daily schedule: `az rest --method post --url "https://management.azure.com$(pulumi -C azure stack output cost_export_scope)/providers/Microsoft.CostManagement/exports/helias-focus-daily/run?api-version=2025-03-01"`.

### Backfilled history

Bronze holds mock provider traffic from 2025-01-01 through today (the real test traffic adds to it on the same days), built in each provider's own shape from the real lines and run through the real pipeline (see ARCHITECTURE.md 3.4). No line is billed to a model before its release date, and budgets come from the registry's `finance_budget_usd` (the `monthly_budget_usd` caps stay $10). Every backfilled row's `_source` starts with `backfill/`; collectors never replace or prune those rows, and a re-run rewrites only them. From `infra/billing/collectors`, with the same environment as the collectors (`TABLE_BUCKET_ARN`, `LANDING_BUCKET`, `ATHENA_RESULTS_BUCKET`, `ATHENA_WORKGROUP`) and an AWS profile:

```sh
export HISTORY_START=2025-01-01                                   # as deployed (components/collectors.py)
.venv/bin/python -m helias_collectors.backfill                    # write the backfill, full refresh (about 5 min)
.venv/bin/python -m helias_collectors.backfill --restate 2025-10  # a provider credit to a closed month: logged as a restatement
.venv/bin/python -m helias_collectors.backfill --reset            # remove every backfilled row, full refresh
.venv/bin/python -m helias_collectors.backfill --roll             # what the mock-traffic Lambda runs hourly
```

The rules the generator follows (the retail calendar, launches, events, model choice, model generations by release date, the fixed `ANCHOR` days count from, which days a roll rewrites) are in `backfill.py` and tested in `tests/test_backfill.py`.

## Local configuration (not in git)

The repository describes the fictional company; this deployment's real account identifiers live in files that `.gitignore` keeps out. Each has a committed example to copy:

| File                         | Holds                                                                                                                                                                         | Example                              |
| ---------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------ |
| `registry/helias.local.yaml` | AWS account email pattern and account ID, Azure billing scope, GCP org, billing accounts, export projects, admin principals; merged over `helias.yaml` by the registry loader | `registry/helias.local.example.yaml` |
| `registry/key-lookup.csv`    | Every provider key ID issued, with app, team and dates (written by the `helias-*-keys` CLIs and Pulumi)                                                                       | `registry/key-lookup.example.csv`    |
| `<project>/Pulumi.prod.yaml` | Per-stack config (AWS profile, GCP project IDs, Anthropic org ID) and the stack's encryption salt                                                                             | `<project>/Pulumi.prod.example.yaml` |

Without `helias.local.yaml`, the registry still loads: GCP and Azure parts that need real accounts are skipped (`org_id`, `billing_scope` null).

**Backup and restore.** All of these files are stored in one AWS Secrets Manager secret, `helias/local-config` (created by `aws/components/local_config.py`; Pulumi never holds its value):

```sh
cd infra
uv run helias-local-config status          # which files differ from the stored copy
uv run helias-local-config push            # store them all (run after editing any of them)
uv run helias-local-config pull [--force]  # after a fresh clone; never overwrites a differing file without --force
```

The `helias-*-keys` CLIs push automatically after they change `key-lookup.csv` (`HELIAS_LOCAL_CONFIG_AUTOPUSH=0` turns that off).

### Pulumi state and secrets

Every project's `Pulumi.yaml` sets `backend.url` to the S3 bucket `helias-pulumi-state-97025737` (versioned, private, TLS-only, old versions kept 180 days), so `pulumi` uses it from that directory regardless of `pulumi login`, and other Pulumi projects on the machine are unaffected. Stack secrets use the KMS key `alias/helias-pulumi` (rotation on): the data key in each `Pulumi.prod.yaml` is wrapped by it. Both use the `helias-deployer` AWS profile.

The bucket and key were bootstrapped once with the AWS CLI (Pulumi can't manage the bucket that holds its own state):

```sh
aws kms create-key --description "Helias Pulumi stack secrets"            # then: aws kms create-alias --alias-name alias/helias-pulumi --target-key-id <id>; enable-key-rotation
aws s3api create-bucket --bucket helias-pulumi-state-<suffix>              # + versioning, public access block, SSE, TLS-only policy, lifecycle
```

New stack in a new project: `pulumi stack init prod --secrets-provider "awskms://alias/helias-pulumi?region=us-east-1&awssdk=v2&profile=helias-deployer"`.

## Code layout

All Python targets 3.14, the newest Lambda runtime, and is fully type-hinted. Lint and format with ruff, and type-check with ty, all through uv.

```
infra/
├─ pyproject.toml           dev tools (ruff, ty) and the shared ruff config
├─ registry/                helias.yaml (the team registry), key-lookup.csv (key IDs, no secrets)
├─ lib/                     helias-infra, the shared library each project installs (editable, via uv)
│  └─ src/helias/
│     ├─ registry/          naming.py (rules), model.py (typed org model), loader.py (validation)
│     ├─ lookup.py          the key lookup table
│     └─ cli/               helias-tree, helias-openai-keys, helias-claude-keys, helias-gemini-keys
├─ aws/                     __main__.py composes components/: storage, organization, iam, bedrock, spend_caps, dummy_traffic
│  └─ lambda/dummy_traffic/ the scheduled Lambda (stdlib + the runtime's boto3)
├─ azure/                   components/: storage, cost_export, hierarchy, subscriptions, foundry; sdks/ (generated)
├─ gcp/                     components/: storage, org_policies, hierarchy, projects, ai_studio, vertex,
│                           billing_export, billing_reader
├─ gemini/                  components/: case_study_key, api_keys
├─ openai/                  components/: case_study_project, projects, access, spending
├─ anthropic/               components/: case_study_workspace, workspaces, service_accounts
├─ dashboard/               the dashboard on ECS Fargate: ECR image, task (read-only lake role), public ALB, CloudFront (HTTPS)
├─ infographic/             the infographic page: private S3 bucket, CloudFront (HTTPS); `bun run deploy` in infographic/ uploads it
└─ billing/                 components/: lake, analytics, medallion, cur_export, collectors, azure_focus, alerts
   └─ collectors/           the collector image (helias_collectors: sources, openai, anthropic, gcp_billing,
                            aws_cur, azure_focus, fx, medallion + sql/, history, changes, contracts,
                            quality, monitor, lake, lock, state); tests/
```

Each `__main__.py` only loads the registry and calls its components in order. A component is a module with a `build()` function that creates resources and exports its outputs.

```sh
cd infra
uv sync                                   # tools + helias-infra
uv run ruff check . && uv run ruff format --check .
uv run pytest lib/tests                   # library tests (CI also runs billing/collectors/tests)
uv run ty check lib                       # the library
(cd aws && uv run --project .. ty check --python .venv .)   # a Pulumi project, against its own venv
uv run helias-tree                        # print the registry tree
uv run helias-openai-keys                 # create OpenAI keys, store them in Secrets Manager
```

## Prerequisites

- Pulumi CLI. State lives in S3 and stack secrets are encrypted with AWS KMS (see "Pulumi state and secrets" below), so every project needs the `helias-deployer` AWS profile, and no passphrase.
- [uv](https://docs.astral.sh/uv/) and Python 3.14. Pulumi uses uv to create each project's `.venv` and install dependencies, including `helias-infra` from `lib/` as an editable install.
- Credentials:

| Project           | Credentials                                                                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aws/`            | `aws configure` or `AWS_PROFILE`                                                                                                                                       |
| `azure/`          | `az login`                                                                                                                                                             |
| `gcp/`, `gemini/` | `gcloud auth application-default login`                                                                                                                                |
| `openai/`         | `export OPENAI_ADMIN_KEY=sk-admin-...`, an Admin key from platform.openai.com → Settings → Organization → Admin keys                                                   |
| `anthropic/`      | `export ANTHROPIC_API_KEY=sk-ant-admin...`, an Admin key from console.anthropic.com → Settings → Admin keys. The organization ID is already set in `Pulumi.prod.yaml`. |

Pass the vendor admin keys as environment variables rather than `pulumi config --secret`, so they never enter stack state. On this machine the keys live in `~/.config/virtasant/vendor-keys.env` (mode 600), and `~/.zshrc` loads that file.

`gemini/Pulumi.prod.yaml` sets `gcp:billingProject` (and `Pulumi.yaml` sets `gcp:userProjectOverride`), because the API Keys API rejects user credentials unless requests name a quota project.

## Deploy

```sh
cd infra/aws     # or azure, gcp, openai, anthropic, gemini, billing, dashboard, infographic
pulumi stack select prod
pulumi up
```

Optional configuration:

```sh
# aws/ (default region us-east-1)
pulumi config set aws:region eu-west-1
pulumi config set bucketPrefix my-bucket

# azure/ (default location eastus)
pulumi config set azure-native:location westeurope
pulumi config set accountPrefix mystorage    # lowercase letters and digits, 16 characters at most
pulumi config set containerName my-container

# gcp/ (gcp:project, the admin project, is set in Pulumi.prod.yaml)
pulumi config set location EU                # default US (multi-region)
pulumi config set bucketPrefix my-bucket

# openai/, anthropic/, gemini/ (names default to virtasant-case-study)
pulumi config set projectName my-project     # openai/
pulumi config set workspaceName my-workspace # anthropic/
pulumi config set keyName my-key             # gemini/
pulumi config set gcp:project <project-id>   # gemini/, defaults to the AI Studio "Default Gemini Project"
```

To read the Gemini API key: `cd gemini && pulumi stack output api_key --show-secrets`.

## Tear down

```sh
pulumi destroy
```

- Buckets: versioning is on, so a non-empty bucket must be emptied, including old object versions, before `destroy` can remove it.
- Anthropic workspaces: these default to `deletion_protection = true`. Set it to `false` and run `pulumi up` before destroying.
- `gemini/`: destroying it deletes the key but leaves the Gemini and API Keys APIs enabled.
- `gcp/`: folders and projects are deletion-protected by default (`deletion_protection`, `deletion_policy = PREVENT`). Deleted projects stay pending deletion for 30 days and their IDs can't be reused.
- `azure/`: subscriptions created through an alias must be cancelled separately; destroying the alias doesn't cancel them.
- `aws/`: the Organization can be deleted only after every member account leaves it. Accounts use `close_on_deletion = false`, so destroying one removes it from the organization without closing it.
