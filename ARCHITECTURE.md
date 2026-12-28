# Architecture Overview

Helias is a fictional fashion retailer (Zara/H&M-like) used for the Virtasant case study: **make AI spend and usage visible across every provider**. This repo builds Helias's AI estate on six channels (AWS Bedrock, Azure OpenAI/Foundry, GCP Vertex AI, Google AI Studio, OpenAI, Anthropic Claude), drives a small hourly dummy workload through it so real bills exist, and lands every provider's usage and cost data in a medallion lakehouse (landing → bronze → silver → gold), queryable with Athena.

Everything is infrastructure as code (Pulumi, Python). Keep this document current when a stack, component, table or flow changes. Operational detail is in `infra/README.md`. Real account identifiers are kept out of git: see "Local configuration" there.

## 1. Project Structure

```
virtasant-case-study/
├── README.md                       what this is, how it works, how to run it
├── ARCHITECTURE.md                 this document
├── Candidate_Brief.pdf             the case study brief (local only, not in git)
├── helias-ai-spend-design.html   the design infographic: one self-contained page (built from infographic/)
├── infographic/                    React + shadcn/Radix source of that page (README.md there); S3 + CloudFront (infra/infographic)
├── .github/workflows/ci.yml        lint, type checks, tests, builds and the prose check on every push
├── proseguard.toml                prose check for the docs and infographic copy (run in CI)
├── dashboard/                      Next.js dashboard over gold (README.md there); ECS Fargate (infra/dashboard)
└── infra/                          all infrastructure code
    ├── README.md                   how to deploy and operate; per-provider detail
    ├── pyproject.toml, uv.lock     dev tools (ruff, ty) and the shared ruff config
    ├── registry/
    │   ├── helias.yaml             THE source of truth: departments, teams, cost centers, apps,
    │   │                           channels per app, budgets, platform settings
    │   ├── helias.local.yaml       real account identifiers, merged over helias.yaml (not in git;
    │   │                           see helias.local.example.yaml)
    │   ├── models.yaml             model catalog: canonical name, vendor, family, aliases
    │   └── key-lookup.csv          every API key ever issued: provider key id -> app, team, env,
    │                               cost center, validity dates (not in git; see key-lookup.example.csv)
    ├── lib/                        helias-infra: shared library (registry model, naming, key lookup, CLIs)
    ├── aws/                        stack helias-storage-aws: organization (OUs, team env accounts), iam,
    │                               bedrock (application inference profiles, keys), spend_caps, dummy_traffic
    ├── azure/                      stack helias-storage-azure: management groups, subscriptions, foundry,
    │                               storage, cost_export (FOCUS daily + last month); sdks/ generated
    ├── gcp/                        stack helias-storage-gcp: folders, projects, org_policies, ai_studio,
    │                               vertex, billing_export (BigQuery), billing_reader (WIF)
    ├── gemini/, openai/, anthropic/   per-vendor stacks: projects / workspaces, keys, spend limits
    └── billing/                    stack helias-billing: the data platform
        ├── components/             lake (landing + S3 Tables bronze/silver/gold), analytics (Glue/Athena),
        │                           medallion (dims, saved queries), cur_export (CUR 2.0 + cost
        │                           allocation tags), collectors (image, Lambdas, IAM), azure_focus
        │                           alerts (SNS + CloudWatch alarms)
        └── collectors/             container image, package helias_collectors (+ tests/):
            ├── sources.py                                         the source catalog (one entry per bronze table)
            ├── openai.py, anthropic.py, gcp_billing.py, fx.py     polling collectors -> bronze
            ├── aws_cur.py, azure_focus.py                         event loaders + hourly sweeps -> bronze
            ├── medallion.py + sql/silver/*.sql + sql/gold/*.sql   bronze -> silver -> gold, incremental by month
            ├── history.py, changes.py, contracts.py               dated dimensions, changed partitions, table contracts
            ├── quality.py, monitor.py                             data-quality checks (Great Expectations), freshness metrics
            ├── backfill.py                                         mock provider history from 2025, rolled forward hourly (roll)
            └── lake.py, lock.py, state.py, handler.py             Iceberg helpers, run lock, state, entry points
```

Pulumi pattern: `__main__.py` loads the registry and calls `components/*.build()`; each component creates resources and exports outputs. Cross-stack data flows only through stack outputs (`StackReference`), one way: `billing` reads the others; nothing reads it back.

## 2. High-Level System Diagram

```
                        infra/registry/helias.yaml + key-lookup.csv  (read at every `pulumi up`)
   ┌───────────┬────────────┬─────────────┬────────────┬─────────────┬──────────────┐
   ▼           ▼            ▼             ▼            ▼             ▼              │
 openai/   anthropic/     gcp/         gemini/      azure/         aws/             │
 projects  workspaces   projects,     AI Studio    subscriptions, accounts,          │
 keys,caps keys         Vertex keys,  keys         Foundry,       Bedrock profiles, │
                        billing export             FOCUS exports  CUR, dummy traffic│
   └──── hourly dummy traffic: one minimal call per key per channel ───────────────┘
                                     │ providers publish usage + cost
                                     ▼
 ┌──────────────────────────── billing/ (AWS us-east-1) ─────────────────────────────┐
 │ LANDING  S3: originals, untouched                                                  │
 │   collect-openai / collect-anthropic / collect-gcp (5 min) · collect-fx (hourly)   │
 │   load-aws-cur (S3 event) · load-azure-focus (Event Grid webhook)                  │
 │ BRONZE   S3 Tables (Iceberg): typed 1:1 per provider + lineage                     │
 │ SILVER   cost_line, usage_line, fx_daily, dim_*  (conformed, attributed, USD)      │
 │ GOLD     spend_daily, usage_daily, model_unit_cost_daily, budget_monthly,          │
 │          reconciliation_daily, pipeline_health                                      │
 │   refresh-medallion (5 min, only on change): Athena UNLOAD -> atomic Iceberg replace│
 └────────────────────────────────────────────────────────────────────────────────────┘
                                     │
                       Athena (workgroup helias-billing): ad hoc SQL, saved queries
```

## 3. Core Components

### 3.1. Registry and shared library (`infra/registry`, `infra/lib`)

The registry models the org: departments → sub-departments → teams (cost center, budget) → apps (app id, short name, channels). `helias.registry` validates it and derives every name and tag. Naming: `--` separator; env container `{team}--{env}`; app `{app-id}--{short-name}--{env}`; key `…--{NN}`; `hl--` prefix only on globally unique names; Bedrock profiles use `_`. Tags: env containers `cost-center/team/env`; app resources `cost-center/app-id/env`; all `managed-by`. `key-lookup.csv` maps provider key ids to apps over time (rotated and retired keys keep their rows), because usage APIs report key ids, not names.

### 3.2. Provider stacks (`aws/`, `azure/`, `gcp/`, `gemini/`, `openai/`, `anthropic/`)

Each makes a team env a native billing boundary (AWS account under an OU, Azure subscription under a management group, GCP project under a folder, OpenAI project, Claude workspace) and gives each app its own resource and key (Bedrock application inference profile, Foundry resource, Vertex key bound to a per-app service account, AI Studio project). Spend caps where the provider allows them. `aws/` also runs `llm-dummy-traffic`, an hourly Lambda making one minimal call per key on every channel.

### 3.3. Data platform (`billing/`): medallion lakehouse

**Ingestion (landing + bronze)**, one Lambda per source, all from one container image (Python 3.14 arm64, PyIceberg, pyarrow):

| Lambda              | Trigger                  | Source → bronze                                                                                        |
| ------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------ |
| `collect-openai`    | 5 min                    | OpenAI Costs + Usage APIs → `openai_costs`, `openai_usage`                                             |
| `collect-anthropic` | 5 min                    | Claude Cost + Usage Admin APIs → `anthropic_cost` (cents, as sent), `anthropic_usage`                  |
| `collect-gcp`       | 5 min                    | Cloud Billing detailed exports (one BigQuery dataset per billing account, keyless WIF) → `gcp_billing` |
| `collect-fx`        | hourly                   | Bank of Canada daily rates → `fx_rates`                                                                |
| `load-aws-cur`      | S3 event on CUR manifest | CUR 2.0 (native export into landing) → `aws_cur`                                                       |
| `load-azure-focus`  | Event Grid webhook       | FOCUS Parquet (daily month-to-date + monthly last month) → `azure_costs`                               |

Bronze rules: polling sources re-read 7 whole UTC days, write only changed rows, and delete rows the provider no longer returns in that window (never on an empty read); GCP rows are keyed on content plus occurrence; CUR and Azure replace their billing period per delivery. One run per collector at a time (S3 conditional-write lock), since Iceberg accepts concurrent appends.

**Conforming (silver) and aggregates (gold).** `refresh-medallion` runs every 5 minutes and rebuilds exactly what changed:

- **Incremental by month.** Bronze is partitioned by month (or billing period). The months a source must rebuild are the partitions touched by Iceberg commits since its last processed snapshot, so late corrections to old months are caught and nothing else is rebuilt.
- **Other triggers.** Months are also rebuilt from the earliest day the dated dimensions change, for FX changes, and for the current month on a new day. Everything is rebuilt only when SQL, rules or contracts change. Explicit restatement: `{"rebuild": {"months": [...], "sources": [...]}}`.
- **Dated attribution.** Every version of the reference data (registry, scopes, model catalog, keys) is a bronze snapshot. Team env, app and scope mappings carry `valid_from`/`valid_to`, and each line is attributed as of its usage day; gold also carries current attribution. A reorganisation or correction is recorded with `effective_from`, so history changes only by a dated fact and only from its date, never silently.
- **One set of rules in `medallion.py`:**
  - attribution (api-key → tag/label → the app's own resource → app project → team scope → unattributed);
  - canonical model, vendor and family from the model catalog, with a normalized fallback that is flagged;
  - token type and normalized tokens;
  - billed and list cost in major units and USD at the day's rate, with FX lineage;
  - `invoice_month`, a stable `line_id`, the retired-key flag and lineage to bronze.
- **Contracts and atomic writes.** Contracts (`contracts.py`) fix every silver and gold table's columns and types; drift fails the run. Every write is Athena `UNLOAD` → contract cast → one PyIceberg replace of the affected partitions.
- **Quality and freshness.** Data-quality checks run on Great Expectations (`quality.py`) after every refresh that writes gold: 29 expectations in 10 checks, on Athena aggregates (conservation from staging to silver to gold, monthly = daily) and on the rebuilt months' silver and gold rows (unique line ids, USD on every line, valid values and name patterns, exact drivers, model mapping, attribution coverage, reconciliation). Each expectation appends a row to `gold.dq_results`; failures fail the refresh and are alarmed. Freshness and liveness metrics (`monitor.py`) are published every run and alarmed against each source's SLA.

### 3.4. Backfilled history (`backfill.py`)

The real lake starts in December 2026, when the hourly dummy traffic began. To show two years of trends and every pipeline step (attribution, FX, the Great Expectations checks, month close, restatements), bronze also holds mock provider traffic from 2025-01-01 through today, at a retailer's scale (a few hundred dollars a day). The real dummy traffic (cents a day) sits on the same days and adds to it. There is one dataset: silver and gold are built from mock and real lines together (`HISTORY_START=2025-01-01`).

`python -m helias_collectors.backfill` builds raw rows in each provider's own shape from the real bronze lines used as templates, so every column is what the provider sends and the silver SQL and attribution rules apply unchanged. Each template is repeated for every day, quantity and cost scaled together by the app's target spend, annual growth (launches ramp in), a fashion retailer's calendar (Black Friday, the January returns wave, fashion weeks, month and quarter close, the February freeze, the August lull) and one-off events (a runaway retry loop, a prompt-caching rollout, a model migration, a paused app, a vendor price cut, two days where billing and the usage API disagree). GCP lines, with no real rows yet, are built from the collector's schema; FX is the real Bank of Canada history for the days the collector hasn't fetched. History is point in time: no line is billed to a model before it shipped. Each of today's models has a lineage of the models before it, with release dates and list prices from models.dev (GPT-4o → GPT-4.1 → GPT-5 → GPT-5.2 → GPT-5.4 → GPT-5.5; Claude 3.5 Sonnet → … → Sonnet 5.6; Gemini 1.5 Flash → … → 3.8 Flash; Claude 3.5 Haiku → Haiku 4.5 on Bedrock). Each app adopts a release a few weeks after launch, and the renamed line carries the new model in every column that names it (OpenAI and Anthropic model ids, Bedrock Marketplace product, Azure deployment and meter, GCP SKU), priced at that generation's input, output and cached-input prices. Every generation is in the model catalog (`registry/models.yaml`).

Every backfilled row's `_source` starts with `backfill/` (`lake.BACKFILL_PREFIX`). A re-run deletes and rewrites only those rows, under each source's collector lock. Provider deliveries never touch them: `lake.upsert`'s prune and `lake.replace_period` (the CUR/FOCUS period replace) both exclude them. Silver keeps the prefix as `bronze_source`, which is how the dashboard knows the data includes mock lines. Reference data gets dated versions of the registry document: today's org with `effective_from` 2025-01-01 (so resources the registry first saw in December still attribute the earlier lines) and 2025's budgets, set in January and re-forecast from 2025-07-01 (each the period's median month plus 20%), then the registry's own finance budgets from 2026-01-01. Budgets are the registry's `finance_budget_usd`, what finance plans each team to spend; `monthly_budget_usd` stays the hard cap on the sample org's accounts and keys ($10) and is never reported as a budget. `history.dated` lets `effective_from` backdate an unchanged row for this. The script then runs the full refresh, checks, month close and monitor. Before the refresh it forgets month close and restatements for months that hold only backfilled history (a regeneration isn't a restatement); the refresh closes them again. `--restate 2025-10` redelivers that CUR billing period's backfilled lines with a 3% credit and runs the incremental refresh, which rebuilds only that month and logs the change in `gold.restatements`; `--reset` removes the backfill. The full backfill runs from a workstation. The mock traffic then keeps going on its own: the `mock-traffic` Lambda runs `roll()` every hour, which rewrites each table's mock lines for yesterday and today (today scaled by how much of the UTC day has passed, so it grows through the day like a provider's running day) and fills any gap after a missed run. Each run replaces only those days, in one commit per table, so the 5-minute incremental refresh rebuilds only the current month. Days come out the same whenever they are generated: the trend and every dated event count from a fixed `ANCHOR` (2026-12-26, when the history was generated), not the run date, and templates average real lines from before it. A month closes 10 days after it ends, long after its last day was rolled.

### 3.5. Dashboard (`dashboard/`)

A Next.js 16 / React 19 app, eleven views over gold: overview, spend breakdown, usage, spend drivers, spend patterns (heatmaps by day of week, day of month and month), channels & price, budgets, waste, attribution, trust, explore. The server reads every gold table in full through Athena (they are small aggregates), keeps it in a stale-while-revalidate cache and sends it column-encoded with the page; all filtering and grouping then runs in the browser, and every piece of view state lives in the URL. An As-of/Current toggle switches between the org as it was on the usage day and as it is now (the dated attribution in gold), so a reorg needs no rebuild. One source, the live lake; the header says up to which day history is backfilled mock data (3.4), and data freshness is shown in the viewer's own locale and time zone. Athena results are read as the result CSV from S3 in one download. Filters and views change the URL through the History API, without a server round trip, because they only re-slice data already in the browser. It runs as one ECS Fargate task behind a public Application Load Balancer, with CloudFront in front for HTTPS (`infra/dashboard`, https://d1gk3n3qrmkuk.cloudfront.net); the task role reads gold and silver and nothing else.

### 3.6. Data agent (`dashboard/agent`, `dashboard/src/lib/agent`)

The dashboard's Ask view: natural-language questions answered from the lake. The harness is Pi Durable, which commits every turn and tool call to SQLite before showing it. It runs Claude Opus 5.5 on low thinking by default, with other Claude and OpenAI models selectable. Its system prompt is a skill (`agent/skills/helias-data/SKILL.md`): ground the names and terms, read the schema, query, check, and answer with a citation after each figure. Its tools wrap one CLI, `helias`, which keeps a DuckDB snapshot of the gold and silver tables (synced from Athena, about 15 s; queries take milliseconds) and offers `search` (fuzzy entity lookup), `docs` (BM25 retrieval over the data dictionary), `schema`, `tables` and read-only `sql`. The snapshot is opened read-only with file and network access off. The chat route turns the durable conversation's commits into an AI SDK UI message stream; the browser shows reasoning, each tool call with its SQL as it is written and run, the answer rendered by @pierre/words, inline citations and a source list. Claude calls use a Claude API key when one is set, otherwise the Helias org's `ant` CLI login.

## 4. Data Stores

### 4.1. Landing: S3 `helias-billing-landing-<account>`

Provider originals exactly as received (gzipped API JSON, export Parquet), under `<provider>/<dataset>/dt=YYYY-MM-DD/`; CUR writes natively to `aws/cur/`. Versioned, SSE-S3, private. Control prefixes: `_state/` (watermarks, hashes, medallion state), `_locks/` (run locks), `_dims/` (dimension document written by Pulumi).

### 4.2. Lakehouse: S3 Tables `helias-billing` (Iceberg, Parquet + zstd)

| Namespace | Tables                                                                                                                                                                          | One row is                                                                                                                                                                                                                                                                  |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bronze`  | `openai_costs`, `openai_usage`, `anthropic_cost` (cents, as reported), `anthropic_usage`, `gcp_billing`, `aws_cur`, `azure_costs` (FOCUS 1.0), `fx_rates`; `registry_snapshots` | one provider line as reported (partitioned by month or billing period) plus `raw` / `_row_key` / `_ingested_at` / `_source`; one version of the reference data                                                                                                              |
| `silver`  | `cost_line`                                                                                                                                                                     | one billed line (key `line_id`, partition `usage_month`): attribution as of the usage day, team env, team, department, cost center, env, app, model / vendor / family, token type, tokens, billed and list cost, currency, USD, FX rate date, invoice month, bronze lineage |
| `silver`  | `usage_line`                                                                                                                                                                    | one usage-API line: uncached / cached / cache-write input, output tokens, requests, same attribution                                                                                                                                                                        |
| `silver`  | `fx_daily`, `dim_team_env`, `dim_app`, `dim_scope`, `dim_key`, `dim_model`                                                                                                      | a currency-day rate; dated reference rows (`valid_from`/`valid_to`) for team envs, apps and scopes; keys (own from/to); the model catalog                                                                                                                                   |
| `gold`    | `spend_daily`                                                                                                                                                                   | day × channel × team env × app × model × token type × attribution (the central fact; `grain_key`, as-of and `current_*` attribution, billed / list / discount USD)                                                                                                          |
| `gold`    | `usage_daily`, `model_unit_cost_daily`, `budget_monthly`, `reconciliation_daily`, `dq_results`, `pipeline_health`                                                               | usage per day and app; billed and list $/1M per day, channel and model; team env × month budget vs actual (budget as of the month); usage vs billing API per day and model; one row per expectation per run; freshness per source and collector                             |

Queried through the Glue federated catalog `s3tablescatalog` (IAM access control) in Athena workgroup `helias-billing`; results in `helias-athena-results-<account>` (30-day expiry). Athena can't create views over S3 Tables, so analysis starting points are saved queries (`helias gold/*`).

### 4.3. Upstream stores (provider stacks)

GCP BigQuery `helias_billing` in the admin project (main billing account) and `hl--ai-platform--prod` (second billing account); Azure Blob `billing-exports/focus/…`.

### 4.4. Secrets: AWS Secrets Manager

Per-app provider keys for the dummy traffic; collector credentials (`collectors/openai-admin-key`, `collectors/anthropic-admin-key`, `collectors/azure-billing`).

## 5. External Integrations / APIs

| Service                                   | Purpose                                             | Integration                                 |
| ----------------------------------------- | --------------------------------------------------- | ------------------------------------------- |
| OpenAI Admin API (Costs, Usage)           | cost and token usage per project/key                | REST, admin key                             |
| Anthropic Admin API (Cost, Usage reports) | cost and token usage per workspace/key              | REST, admin key                             |
| Google Cloud Billing export → BigQuery    | Gemini and Vertex AI cost with request labels       | BigQuery REST, Workload Identity Federation |
| AWS Data Exports (CUR 2.0)                | Bedrock (incl. Marketplace Claude) and all AWS cost | native export to S3, S3 event               |
| Azure Cost Management exports (FOCUS)     | Foundry / Azure OpenAI cost per resource and tag    | Blob + Event Grid webhook, SAS read         |
| Bank of Canada Valet                      | daily FX                                            | REST, no auth                               |
| LLM inference APIs (six channels)         | dummy traffic only                                  | REST with per-app keys                      |

## 6. Deployment & Infrastructure

Cloud providers: AWS (one management account and organization, us-east-1), Azure (MG `helias`, MCA billing), GCP (a Cloud Identity organization, two billing accounts), plus OpenAI, Anthropic and Google AI Studio orgs.

Key services: Lambda (container images), ECS Fargate, Application Load Balancer, CloudFront (the dashboard and the infographic), EventBridge Scheduler, S3, S3 Tables, Glue Data Catalog, Athena, Secrets Manager, Data Exports, Cost Explorer cost allocation tags, Budgets, Organizations/SCPs; Azure Cost Management, Event Grid, Blob Storage, AI Foundry; GCP BigQuery, Workload Identity Federation, Vertex AI, Org Policy.

CI/CD: none. Stacks deploy from a workstation with `pulumi up` (one `prod` stack per project). State lives in a versioned S3 bucket (`backend.url` in each `Pulumi.yaml`); stack secrets are encrypted with the KMS key `alias/helias-pulumi`. Both were bootstrapped with the AWS CLI. The gitignored local files are backed up in Secrets Manager `helias/local-config` (`helias-local-config push|pull`). `billing/` needs `BUILDX_NO_DEFAULT_ATTESTATIONS=1` (Lambda wants single-platform Docker v2 images). Pulumi builds and pushes the collector image. A few one-time steps can't be done by Pulumi (Azure resource provider registration, enabling GCP billing exports in the console); they are in `infra/README.md`.

Monitoring & logging: CloudWatch Logs per Lambda (30 days); one JSON summary line per run. Alarms (SNS email to registry `alerts.ops`) on Lambda errors, the dead-letter queue, data-quality failures, per-source freshness against its SLA, per-collector heartbeats and credential expiry. `gold.dq_results` and `gold.pipeline_health` hold the history.

## 7. Security Considerations

- **Authentication**: provider keys only in Secrets Manager. GCP from AWS is keyless (WIF scoped to one AWS role; the org forbids key files). Azure Blob via a read/list SAS for one container with a fixed expiry. The Event Grid webhook rejects requests without a shared code.
- **Authorization**: least-privilege IAM per role (collectors can delete only their own `_locks/*` in landing); S3 Tables/Glue in IAM mode; GCP org policy restricts outside principals to an explicit list.
- **Spend safety**: hard caps where enforceable (OpenAI limits, AWS SCP via budget action, Azure Foundry cost controls), budgets with alerts elsewhere.
- **Infrastructure state**: Pulumi state in a private, versioned, TLS-only S3 bucket; stack secrets encrypted with KMS (no passphrase); local-only config backed up in Secrets Manager.
- **Dashboard exposure**: the demo link is public with no sign-in, so anyone with it can read the dashboard's data and, spend on the chat's keys: within 20 questions per visitor an hour, 200 a day, and the $10 monthly caps on the chat app's OpenAI project and Claude workspace. The agent's copy of the lake has no private identifiers (key, account and project IDs, ARNs, file paths). The task role is read-only on gold and silver; its security group admits only the load balancer.
- **Encryption**: TLS everywhere; SSE-S3; S3 Tables, BigQuery and Azure Storage encrypted at rest by default.

## 8. Development & Testing Environment

Infrastructure: Python 3.14 and uv (`cd infra && uv sync`; each Pulumi project has its own venv via `pulumi install`); ruff (strict, generated SDKs excluded) and ty per project. Credentials: `~/.config/virtasant/vendor-keys.env`, AWS profile `helias-deployer`, `az` and `gcloud` logged in.

Dashboard: Bun and Node ≥ 22.12; `bun run typecheck`, `bun run lint` (oxlint), `bun run test` (the agent CLI's guardrails and retrieval), `bun run build`.

Testing: pytest suites for the library (`infra/lib/tests`) and the collectors (`infra/billing/collectors/tests`: dated dimensions, change detection, contracts, SQL assembly, the Great Expectations suites). GitHub Actions (`.github/workflows/ci.yml`) runs ruff, ty and both suites on every push, with no cloud credentials. [ProseGuard](https://github.com/racetozero/proseguard) checks the docs and the infographic's copy there too. A commit hook formats and lints the code after `uvx prek install`; `just fmt` runs it on every file. In production, the data-quality checks assert the invariants on every refresh.

## 9. Future Considerations / Roadmap

- Pending first deliveries: GCP billing exports (Gemini / Vertex rows; `stale-gcp_billing` alarms until then), Azure's last-month export (first run early next month).
- Pending quotas: GCP billing project links (7 team projects unbilled), Azure subscription limit (2 team envs deferred), AWS Lambda concurrency (10 → 1000).
- Deliberately deferred:
  - **A dedicated data account.** The billing platform runs in the management account; the end state moves it to its own account, with CUR replicated there.
  - **Cloud-channel usage metrics** (Bedrock CloudWatch, Azure Monitor, Vertex Monitoring) would give request counts and reconciliation for the cloud channels too.
  - **A bronze replay tool.** Landing holds every original and bronze has snapshots; a tool to rebuild bronze from landing would make recovery one command.
- Write-audit-publish with Iceberg branches, so a failed data-quality check blocks publishing instead of alarming after it.
- Deploy the dashboard (container or Lambda with a read-only role on gold and the Athena workgroup, behind SSO).
- Delete two empty GCP folder trees left from an earlier registry (`commerce/checkout/payments`, `engineering/product-engineering/search`); nothing is in them.
- Trim temporary broad GCP grants.

## 10. Project Identification

Project name: Helias AI spend visibility (Virtasant case study)

Repository: `virtasant-case-study`

Primary contact: Charita Koya

Date of last update: 2026-12-25

## 11. Glossary / Acronyms

- **Team env**: a team in one environment (`storefront--prod`); maps to one AWS account, Azure subscription, GCP project, OpenAI project or Claude workspace.
- **App id**: permanent app identifier (`app2101`), the join key across tags, labels and the key lookup.
- **Channel**: how an app reaches a model (openai, anthropic, bedrock, azure-openai, vertex, gemini); **cloud** channels are Bedrock, Azure OpenAI, Vertex; **direct** are the vendors.
- **Canonical model**: one name per model across channels (`gpt-4.1-mini-2025-04-14` and Azure deployment `gpt-4.1-mini` → `gpt-4.1-mini`).
- **Medallion**: landing (originals) → bronze (typed 1:1) → silver (conformed, attributed) → gold (business aggregates).
- **Attribution**: how a cost line was tied to an app (`api-key`, `resource-tag`, `resource-name`, `request-label`, `principal-tag`, `resource-id`, `app-project`, `team-scope`, `unattributed`).
- **Volume / mix / price**: the exact split of a spend change into more tokens, a shift between models, and a change in price per token.
- **CUR 2.0**: AWS Cost and Usage Report via Data Exports. **FOCUS**: FinOps Open Cost and Usage Specification.
- **S3 Tables**: AWS managed Iceberg tables. **Iceberg**: open table format (snapshots, schema evolution, atomic commits).
- **WIF**: GCP Workload Identity Federation. **SAS**: Azure Shared Access Signature. **SCP**: AWS Service Control Policy.
- **Units per USD**: FX rate stored as units of a currency one USD buys that day; `cost_usd = cost / units_per_usd`.
