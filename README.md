# Helias AI spend visibility

One place to see what a company spends on AI, who spends it, and whether the usage and cost reports agree.

Helias is a fictional fashion retailer. Its teams use AI through six channels: OpenAI, Anthropic and Google AI Studio directly, and AWS Bedrock, Azure OpenAI and Google Vertex AI through the clouds. Each one reports its costs in its own format. This project collects all six, turns them into one set of tables, and puts a dashboard on top. I built it for the Virtasant case study.

**[Open the live dashboard](https://d1gk3n3qrmkuk.cloudfront.net)** or **[see the design on one page](https://dekptgkkdjl12.cloudfront.net)**

![The dashboard's overview: spend, budget and spend by channel](infographic/src/assets/dashboard/overview.webp)

> **About the data.** Helias, its teams and its budgets are made up. Most of the spend is mock data from January 2025 onwards. A small amount is real: a scheduled function makes tiny calls to the AI providers so that real cost reports arrive too. Both go through the same pipeline.

## Questions it answers

| Question                                                 | Where to look in the dashboard                                 |
| -------------------------------------------------------- | -------------------------------------------------------------- |
| What are we spending, by team, app and model?            | Overview, Spend breakdown                                      |
| Is spend rising because of usage, price or model choice? | Spend drivers                                                  |
| Which channel is cheapest for the same model?            | Channels & price                                               |
| Where is the waste?                                      | Waste                                                          |
| Who owns this cost?                                      | Attribution                                                    |
| Can I trust the numbers?                                 | Trust                                                          |
| Anything else                                            | Ask the data, a chat that writes the SQL and shows its sources |

## How it works

```mermaid
flowchart LR
  subgraph Providers
    P1[OpenAI]
    P2[Anthropic]
    P3[Vertex AI and<br/>Google AI Studio]
    P4[Azure OpenAI]
    P5[AWS Bedrock]
    P6[Bank of Canada<br/>exchange rates]
  end
  subgraph Collect [Lambda functions]
    C1[collect-openai]
    C2[collect-anthropic]
    C3[collect-gcp]
    C4[load-azure-focus]
    C5[load-aws-cur]
    C6[collect-fx]
  end
  subgraph Lake [Data lake on S3]
    L[(Landing<br/>original files)]
    B[(Bronze<br/>one table per report)]
    S[(Silver<br/>one shared format, in USD)]
    G[(Gold<br/>daily and monthly totals)]
  end
  P1 --> C1
  P2 --> C2
  P3 --> C3
  P4 --> C4
  P5 --> C5
  P6 --> C6
  Collect -->|originals| L
  Collect -->|rows| B
  B -->|refresh-medallion| S --> G
  G --> D[Dashboard]
  S & G --> A[Chat agent]
```

1. **Collect.** One Lambda function per source. OpenAI, Anthropic and Google Cloud are checked every 5 minutes, and exchange rates every hour. AWS and Azure deliver files, and each delivery starts its function.
2. **Keep the original.** Every response or file is saved untouched in S3, then loaded into a bronze table with the provider's own columns.
3. **Make it comparable.** `refresh-medallion` runs every 5 minutes and does work only when something changed. It gives every line the same columns, one name per model, a token type, a cost in USD and an owner. It rebuilds only the months that changed.
4. **Find the owner.** Each cost line is matched to an app by its API key first, then by tag or label, then by the resource or project it ran in. If only the team is known, it goes to the team. If nothing matches, it is marked unattributed instead of being hidden.
5. **Check it.** 29 Great Expectations checks run after every refresh that writes new totals. They confirm that no cost is lost between layers, and they compare each vendor's usage report with its cost report. A failure sends an alert.
6. **Show it.** The dashboard reads the gold tables. The chat agent has its own read-only copy of silver and gold, with account and key IDs removed.

### Where ownership comes from

[`infra/registry/helias.yaml`](infra/registry/helias.yaml) lists every department, team, app and budget. The infrastructure code reads it to create the accounts, projects, keys and tags, and the pipeline reads it to assign costs. Names follow one pattern, so a key called `app2101--search--prod--01` already says which app and environment it belongs to. Changes are dated, so moving an app to another team does not rewrite last month.

## What is in this repo

| Folder                                  | What it holds                                                                                                                       |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| [`infra/`](infra/README.md)             | All the cloud infrastructure, in Python with Pulumi. One project per provider, plus the pipeline, the dashboard and the design page |
| `infra/billing/collectors/`             | The pipeline: collectors, SQL, quality checks and tests                                                                             |
| `infra/registry/`                       | Teams, apps, budgets and the model list                                                                                             |
| [`dashboard/`](dashboard/README.md)     | The Next.js dashboard and the chat agent                                                                                            |
| [`infographic/`](infographic/README.md) | The source of the one-page design, built into `helias-ai-spend-design.html`                                                         |
| [`ARCHITECTURE.md`](ARCHITECTURE.md)    | The full design: tables, rules, security and what is left to do                                                                     |
| [`DESIGN.md`](DESIGN.md)                | The design system of the dashboard and the design page: spacing, rules, corners and shared parts                                    |

## Run it

You need [uv](https://docs.astral.sh/uv/) with Python 3.14, and [Bun](https://bun.sh) with Node 22.12 or newer.

**Without any cloud account**, you can run the tests and the design page:

```sh
# Tests for the shared library
cd infra
uv sync
uv run pytest lib/tests

# Tests for the pipeline (still in infra/)
uv venv billing/collectors/.venv --python 3.14
uv pip install --python billing/collectors/.venv -e billing/collectors pytest
billing/collectors/.venv/bin/python -m pytest billing/collectors/tests

# The design page
cd ../infographic
bun install
bun run dev
```

**The dashboard** reads the live tables, so it needs AWS credentials for an account where the pipeline is deployed:

```sh
cd dashboard
bun install
AWS_PROFILE=<your-profile> bun run dev
```

**To deploy your own copy**, you need accounts with the providers. Copy the example files, fill in your own IDs, and follow [`infra/README.md`](infra/README.md):

| Copy this                                  | To this                            |
| ------------------------------------------ | ---------------------------------- |
| `infra/registry/helias.local.example.yaml` | `infra/registry/helias.local.yaml` |
| `infra/registry/key-lookup.example.csv`    | `infra/registry/key-lookup.csv`    |
| `infra/<project>/Pulumi.prod.example.yaml` | `infra/<project>/Pulumi.prod.yaml` |

The state bucket in each `Pulumi.yaml` is mine, so change `backend.url` to your own. The copied files are ignored by git.

## Secrets

There are no keys or account IDs in this repo. API keys are in AWS Secrets Manager, account IDs are in the ignored files above, and Google Cloud is read without a stored key. CI runs the linters, tests and builds with no cloud credentials.

The live dashboard has no sign-in because it shows demo data. The chat has a daily question limit, and its AI accounts have a monthly spending cap.
