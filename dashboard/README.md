# Helias AI spend dashboard

An interactive Next.js dashboard over the gold layer of the billing lakehouse (`infra/billing`). It answers one question per view: where AI money goes, why it moved, what it buys, and whether the numbers can be trusted.

## Run it

Requires Bun and Node ≥ 22.12 (Turbopack). Run from this directory:

```sh
bun install
bun run dev                     # http://localhost:3000
```

It needs AWS credentials that can run Athena in the `helias-billing` workgroup, e.g. `AWS_PROFILE=helias-deployer bun run dev`, and shows one dataset: the live gold tables, cached on the server. Each provider's lines are mock traffic from January 2025, rolled forward hourly by the `mock-traffic` Lambda and run through the real pipeline (`infra/billing/collectors/.../backfill.py`), plus the real test traffic since December 2026. The header says "Mock data, updated hourly", or up to which day while a provider lags behind. If the load fails, the page says why rather than showing zeros.

Environment variables (all optional):

| Variable | Default | Purpose |
|---|---|---|
| `AWS_REGION` | `us-east-1` | Athena region |
| `ATHENA_WORKGROUP` | `helias-billing` | workgroup (it owns the result location) |
| `GOLD_CACHE_TTL_MS` | `120000` | how long the server reuses a gold load before refreshing in the background |
| `OPENAI_API_KEY` | | the data agent's OpenAI models |
| `HELIAS_AGENT_ANTHROPIC_API_KEY` | | a Claude API key for the data agent; `ANTHROPIC_API_KEY` works too unless it is an Admin key |
| `HELIAS_ANT_PROFILE` | `helias-admin` | without a Claude key, the agent uses this `ant` CLI profile's Claude Developer Platform login (`ant auth login`, scope `user:inference`), refreshed by `ant auth print-credentials` |
| `HELIAS_SNAPSHOT_MAX_AGE_S` | `900` | how old the agent's DuckDB snapshot of the lake may get before a question refreshes it in the background |
| `HELIAS_BUN` | `bun` | the Bun binary the agent's tools run the `helias` CLI with |

Checks: `bun run typecheck`, `bun run lint` (Biome), `bun run test` (the agent's CLI), `bun run build`.

## Views

| View | Question | Built from |
|---|---|---|
| Overview | How much, is it on budget, where does it go? | `spend_daily`, `budget_monthly`, `pipeline_health` |
| Spend breakdown | Spend by any dimension, by month; cost centers for finance; model families by channel | `spend_daily` |
| Usage | Tokens by type, requests, tokens per request, cache hit rate per app | `spend_daily` (billed tokens), `usage_daily` (usage APIs) |
| Spend drivers | Why did spend change month over month? Exact volume / mix / price / new / stopped bridge, biggest movers | `spend_monthly` |
| Spend patterns | When does spend happen? Heatmap of spend, tokens or requests per day. Daily: by calendar week, month or any dimension against day of week, day of month or month. Weekly and monthly: the weeks or months of the range against any dimension, or week of month by month and month of year by year; busiest and quietest weekday, weekend share, peak day | `spend_daily`, `usage_daily` |
| Channels & price | Same model, different channel: $ per 1M tokens (billed or list), cheapest channel and the saving | `model_unit_cost_daily` |
| Budgets | Budget vs spend vs run-rate forecast per team env, runway | `budget_monthly` |
| Waste | Spend with no owner, no app, on retired keys or in non-prod; low cache hit; cheaper channels | `spend_daily`, `usage_daily`, `model_unit_cost_daily` |
| Attribution | How each cost line was tied to an app, and what still needs an owner | `spend_daily` |
| Trust | Usage API vs billing API reconciliation, data-quality checks, source freshness, month close and restatements | `reconciliation_daily`, `dq_results`, `pipeline_health`, `month_close`, `restatements` |
| Explore | Free pivot (up to three row dimensions × one column) with CSV export | `spend_daily` |
| Ask the data | Questions in plain words, answered by the data agent with the SQL it ran and a source for every number | the lake, through the `helias` CLI |

Every chart has a tooltip; clicking a bar, tile or cell filters by it.

## How it works

- **One load, client-side slicing.** The server reads each gold table in full (they are small aggregates) through Athena. The browser downloads them once (`/api/data`), and filtering, grouping and comparing then happen there (`lib/cube.ts`), so every interaction is instant and needs no query.
- **Figures before history.** The page is a skeleton of a few kilobytes, and the data is a separate download that starts with it. The download is a gzip file of JSON lines, newest first (`lib/parts.ts`): the first line holds the last 62 days, all the default views need, and each later line an older block. The dashboard shows from the first line; the browser reads the rest when idle (`lib/use-dataset.ts`). A range or comparison that starts earlier shows a skeleton until the history is in.
- **Compact rows.** `lib/columnar.ts` encodes each block by column, without loss: repeated strings once, a column that follows from another (month from day, family from model) as a lookup, and list price only where it differs from billed.
- **Reading Athena.** Results are read as the CSV Athena writes to S3, in one download (paging `GetQueryResults` 1,000 rows at a time takes minutes on two years of gold); the column types come from the query metadata.
- **No round trip for a filter.** Filters and views only re-slice data already in the browser, so they change the URL through the History API (which Next keeps in sync with `useSearchParams`), and the sidebar's links don't prefetch.
- **Server cache.** `lib/dataset.ts` keeps the last load in memory, already encoded and compressed, and refreshes it in the background after `GOLD_CACHE_TTL_MS` (stale-while-revalidate); concurrent requests share one in-flight load. The first load starts with the server (`instrumentation.ts`). The file's ETag changes only when a table does, so reloading unchanged data costs a 304. To read it from a script: `curl -s localhost:3000/api/data | gunzip`.
- **Scripts on demand.** The chat's libraries (AI SDK, Markdown, syntax highlighting, SQL formatting) load when a pointer or focus reaches its link, and ECharts loads after the figures are up.
- **Times.** Timestamps (data freshness, source ages) show in the viewer's own locale and time zone with a relative age ("3m ago"), rendered after hydration (`lib/use-now.ts`) so server and browser HTML match; usage days stay UTC calendar days, as in the lake.
- **State in the URL.** View, date range, grain, comparison period, attribution basis, grouping, month and every dimension filter are URL parameters (`lib/filters.ts`), so a view can be bookmarked or shared and the back button works.
- **As of usage day vs current org.** Gold keeps each line's team, app and cost center as of the usage day and also the current ones. The toggle switches every view between them, so a reorg shows history either way without rebuilding anything.
- **Billed is the number of record.** Spend is billed USD after discounts; list cost is shown as context (discount KPI, list-price basis on Channels & price). The basis toggle appears only when billed is below list in the range, with how far; today they are equal (apart from a few cents of OpenAI complimentary tokens: the backfill pays list), so it is hidden.
- **Grain.** Day / Week / Month regroups every timeline: the time-series charts, the Spend patterns heatmap and the Trust reconciliation calendar (worst status of a period's days). Views that are monthly by design or have no timeline (Spend breakdown, Spend drivers, Budgets, Explore, Channels & price) hide the toggle (`NO_GRAIN` in `lib/filters.ts`).
- **Exact drivers.** `gold.spend_monthly` splits each month's change per row into volume, price, new, stopped and other, and the rows add up exactly (checked by the `drivers_exact` data-quality check). Mix is derived in the dashboard as the per-row volume effect minus the aggregate volume effect (token change × the previous month's blended price).
- **UI.** shadcn/ui on Radix primitives (`src/components/ui/`, generated by the shadcn CLI and not hand-edited; Biome skips it), designed around H&M's palette with the layout habits of Apple and Airbnb. The page is white and has no card boxes: a hairline and white space start each section, and headline figures sit straight on the page. Text and single-series charts are ink (#222), selection and hover are warm stone, and red (#E50010) is kept for the mark, the Filter button and marks that need attention. The mark is Helias's own; H&M's logo is not used. Type is Hanken Grotesk (SIL Open Font License), served from `src/app/fonts/`. The filter toolbar is one rounded capsule, each cell a label over its current value, and turns translucent as content scrolls under it. Spend and price changes are green when they fall and red when they rise; token and request changes stay ink, since more use is neither good nor bad. Controls respond on press, popovers grow from their trigger on a critically damped spring, and `prefers-reduced-motion` / `prefers-reduced-transparency` turn motion and blur off. Views compose the blocks in `components/blocks.tsx` and the tokens in `app/globals.css`, never raw colours. axe-core reports no violations on any view.
- **Filters.** One toolbar, which folds into a two-column card on phones: the range (with its dates), the comparison window, the grain and the org basis (as of usage day or current), then a single Filter button. It opens the dimensions grouped as Organisation, Provider, Model and Ownership; picking one shows its values as a searchable multi-select (Radix popover + cmdk). Options are faceted: they show only values that exist under the other active filters, with the spend of each, so choosing a department narrows the team and app lists. Options carry context (an app's id and team, a team's department), and every list has Select all and Clear. Each active filter is a chip that reopens its values; its × removes it.
- **Restraint.** The UI follows "How to unslop your UI" (@gkurttech): titles are plain nouns ("Spend by team and app", "Flagged lines") with no explanatory subtitle; a subtitle stays only when it carries data (a total) or a chart's key. Badges and status dots mark exceptions only (a failing or warning check, a stale source, an over-budget team), never the normal state; zero-value categories and $0 lines are left out. Table rows and list items that lead somewhere are clickable as a whole, with a chevron that is the keyboard target. Clicking a chart element, row or list item filters the dashboard to it, and clicking it again removes that filter (`pick` in `components/dashboard.tsx`). Skeletons have the shape of what they stand in for (`components/skeletons.tsx`). Until the data is in, the page shows its shell and the view's own blocks at their real sizes (`app/page.tsx`); until a chart's first frame, it shows a skeleton of its kind (bars, lines, area, donut, treemap, heatmap with the chart's own rows and columns, scatter), legend row included. Placeholders reserve their text's width, so nothing shifts (layout shift is 0 on every view).
- **Chart help.** Every chart and table card has an info icon beside its title: hover or focus it for what the card shows and how to read it. The texts live in one place, `src/lib/card-info.ts`, keyed by card id; a test fails if a card has none.
- **Chart types.** Every stacked time series (spend over time, attribution, tokens, requests) has an icon picker: stacked bars, lines, stacked area, share of total (100%) and a donut of the period's totals. Each card's choice is its own URL parameter (`chart-<card id>`). Heatmap cells are the average per day (a cell's total over the calendar days in it), so a team × Monday cell compares with a calendar day; gold is daily, so there is no hour of day.
- **Charts.** ECharts 6 through one wrapper (`components/echart.tsx`): it loads only the chart types used (`components/echarts.ts`, tree-shaken), waits for the page's font, draws charts that appear together a frame apart, animates for a quarter of a second, resizes with the container, respects reduced motion, and labels the canvas for screen readers. A chart whose labels need more room than a phone has scrolls sideways, as the tables do.
- **Logos.** Every channel, model vendor and collector feed wears its logo before its name: chart legends, category axes and tooltips (added in one pass, `branded` in `components/echart.tsx`, so series names stay plain for colours and click filters), tables, lists and filter chips and options (`Brand` in `components/blocks.tsx`). `lib/brands.ts` maps names to the files in `public/logos/`: OpenAI and Anthropic from models.dev, the rest from thesvg. Bedrock and the Amazon vendor use AWS, Gemini uses Google AI Studio, Vertex uses Google Cloud, Azure OpenAI uses Microsoft Azure and the Google vendor uses the Google "G". Model names and the agent's answers have no logos.
- **Chart colours.** Ink, then red, then clothing tones (ochre, denim, blush, olive, burgundy, camel). Neighbours in the order stay apart under the common forms of colour blindness. A channel or model vendor keeps its colour in every chart, whatever its rank or the filters. Heatmaps use one red ramp from light to dark. No chart has two value axes: measures in different units (spend, tokens, price) get a panel each over a shared time axis.

## The data agent (Ask the data)

A chat over the lake, for questions the views don't answer directly ("which teams are over budget this month", "why did spend change in November").

- **Harness.** [Pi Durable](https://docs.earendil.com/pi/latest/durable) (`@earendil-works/pi-durable`): every conversation, model turn and tool call is committed to SQLite (`.agent/sessions.sqlite`) before it is shown, so a restart resumes a run where it stopped. `src/lib/agent/harness.ts` opens one harness per server with one extension, `helias-data`: its system prompt is the skill, its tools are the CLI's commands.
- **Skill.** `agent/skills/helias-data/SKILL.md` (Agent Skills format) steers every answer: ground the names people use (`helias_search`), ground the business terms (`helias_docs`), read the table's schema, query in SQL, check the result, answer in a few sentences with a citation after every figure. Its references (`tables.md`, `glossary.md`, `recipes.md`) are the data dictionary the docs tool retrieves from (BM25 over their sections): the retrieval half of the agentic RAG.
- **Tools.** One CLI, `agent/helias.ts` (`bun run helias -- <command>`), used by people and by the agent alike: `sync` copies the gold tables and the silver lines and reference tables from Athena into a DuckDB file (`.agent/helias.duckdb`, about 15 s), and `tables`, `schema`, `search`, `docs`, `sql` read it in milliseconds. The agent's tools are thin wrappers that run the CLI with `--json`. DuckDB opens the snapshot read-only, with file and network access off and its settings locked, and the CLI accepts one SELECT/WITH statement at a time, so a generated query can read the snapshot and nothing else. A question refreshes a snapshot older than 15 minutes in the background.
- **Models.** Claude Opus 5.5 on low thinking by default; the selectors over the chat (AI Elements Model Selector) offer the harness and Claude or OpenAI models, with provider logos from [models.dev](https://models.dev) and Pi's from thesvg, and the thinking level.
- **Streaming.** `/api/chat` speaks the AI SDK UI message stream. `src/lib/agent/stream.ts` watches the durable conversation and turns its commits into chunks: the throttled partial answer as text and reasoning deltas, each tool call from its first argument to its result (a query's SQL types itself out, then runs, then shows its rows), one step per model turn. The browser renders it with shadcn's AI Elements patterns (Chat on Message Scroller, Tool and Reasoning on Trace, Code Block for SQL, Sources and Inline Citation on Hover Card) and the answer's Markdown with [`@pierre/words`](https://diffs.com/docs#words), which repairs unfinished syntax while it streams. Once the answer is complete, each `[n]` becomes an inline citation that opens its query or passage, and the sources are listed under the answer.

## Code layout

```
src/
agent/
├── helias.ts            the helias CLI: lake snapshot (DuckDB), tables, schema, search, docs, sql
├── helias.test.ts       its guardrails and retrieval
└── skills/helias-data/  the agent's skill (SKILL.md) and its data dictionary (references/)
src/
├── app/                 layout, page (skeleton, then <Dashboard>), api/data and api/chat routes, icon, fonts/ (Hanken Grotesk)
├── components/
│   ├── dashboard.tsx    shell: sidebar and mobile sheet navigation, header badges, filter state, view switch
│   ├── filter-bar.tsx   range, grain, comparison, attribution basis, grouped faceted filters
│   ├── echart.tsx       chart wrapper and palette
│   ├── echarts.ts       ECharts with the parts used, loaded on demand
│   ├── blocks.tsx       cards, KPIs, tables, selects, toggle groups, badges (on shadcn/ui)
│   ├── agent/           the chat's pieces: selectors, tool calls, citations and sources, the answer
│   ├── ui/              shadcn/ui components (Radix), generated
│   └── views/           one file per view, plus common.ts (shared series, decomposition, prices)
└── lib/
    ├── types.ts         gold row shapes and dimensions
    ├── athena.ts        Athena query runner (server only; athena-client.ts is shared with the CLI)
    ├── agent/           the data agent: catalog (models, harnesses), harness (Pi Durable), stream (to AI SDK chunks)
    ├── gold.ts          gold table loading and mapping (server only)
    ├── dataset.ts       the packed dataset and its cache (server only)
    ├── parts.ts         the dataset cut into parts, newest first, and joined again
    ├── columnar.ts      column-wise encoding of a part
    ├── use-dataset.ts   the download and the dataset in the browser
    ├── filters.ts       URL state, date windows, buckets
    ├── cube.ts          slice, group, sum, change
    ├── format.ts        USD, percent, tokens, $ per 1M, relative time
    └── use-now.ts       hydration-safe clock for relative times
```

React rules: no direct `useEffect` in components (only inside the chart wrapper's hook and the generated code-highlighting hook); the React Compiler is on, so there is no manual `useMemo` or `useCallback`.

## Deployed

Live at **https://d1gk3n3qrmkuk.cloudfront.net** (Pulumi project `infra/dashboard`): one ECS Fargate task (arm64, 1 vCPU, 2 GB) built from `Dockerfile`, behind a public Application Load Balancer, with CloudFront in front for HTTPS (browsers block or warn on plain-HTTP links, and the load balancer has no certificate without a domain). CloudFront caches only `/_next/static/*`; pages, data and the chat stream go to the task. The task role reads the lake read-only (Athena in the `helias-billing` workgroup, gold and silver through S3 Tables, the results bucket). One task on purpose: the agent's sessions and lake snapshot live on its disk, rebuilt on restart. `/api/health` is the load balancer's check.

The data agent is an app of its own in the registry: **info-tech** › **spend-chat** (app1401, cc-1400), so its model spend is attributed like any app's, not left unowned. Claude needs no key: the task uses workload identity federation. STS issues the task role a short-lived JWT (AWS outbound web identity federation), and a federation rule in `infra/anthropic` lets exactly that role act as service account `app1401--spend-chat--prod` in workspace `info-tech--prod`, with inference scope only. The app renews the JWT every 5 minutes (`src/lib/agent/harness.ts`), and the Anthropic SDK exchanges it for a short-lived access token. OpenAI uses the app's key from `openai/app1401--spend-chat--prod--01`. The OpenAI project and the Claude workspace are each capped at $10 a month.

On the public link the chat is bounded twice. `/api/chat` allows 20 questions per visitor an hour, 200 a day in total and 2,000 characters a question (`src/lib/agent/limits.ts`); the providers' caps stop the rest. The agent's lake copy drops every private identifier (key IDs, account and project IDs, resource ARNs, file paths) at sync, so no answer can reveal them.

Deploy a change with `cd infra/dashboard && BUILDX_NO_DEFAULT_ATTESTATIONS=1 pulumi up -s prod` (it rebuilds and pushes the image); `pulumi destroy` removes it all.

## Not done yet

- Open to anyone with the link: the demo has no sign-in. Behind SSO (an ALB OIDC action or CloudFront with an identity provider) before real data.
- Request counts and reconciliation exist only for the direct vendors (OpenAI, Claude); the cloud channels need their monitoring metrics in the lake first.
