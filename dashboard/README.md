# Helias AI spend dashboard

An interactive Next.js dashboard over the gold layer of the billing lakehouse (`infra/billing`). It answers one question per view: where AI money goes, why it moved, what it buys, and whether the numbers can be trusted.

## Run it

Requires Bun and Node ≥ 22.12 (Turbopack). Run from this directory:

```sh
bun install
bun run dev                     # http://localhost:3000
```

| Mode | How | Data |
|---|---|---|
| Live | AWS credentials that can run Athena in the `helias-billing` workgroup, e.g. `AWS_PROFILE=helias-deployer bun run dev` | the gold tables, cached on the server |
| Sample | `?source=sample`, or the Live/Sample switch in the header | a deterministic 210-day dataset in the gold shapes, badged "Sample data" |

If the live load fails, the page says why and links to sample mode.

Environment variables (all optional):

| Variable | Default | Purpose |
|---|---|---|
| `AWS_REGION` | `us-east-1` | Athena region |
| `ATHENA_WORKGROUP` | `helias-billing` | workgroup (it owns the result location) |
| `GOLD_CACHE_TTL_MS` | `120000` | how long the server reuses a gold load before refreshing in the background |

Checks: `bun run typecheck`, `bun run lint` (Biome), `bun run build`.

## Views

| View | Question | Built from |
|---|---|---|
| Overview | How much, is it on budget, where does it go? | `spend_daily`, `budget_monthly`, `pipeline_health` |
| Spend breakdown | Spend by any dimension, by month; cost centers for finance; model families by channel | `spend_daily` |
| Usage | Tokens by type, requests, tokens per request, cache hit rate per app | `spend_daily` (billed tokens), `usage_daily` (usage APIs) |
| Spend drivers | Why did spend change month over month? Exact volume / mix / price / new / stopped bridge, biggest movers | `spend_monthly` |
| Channels & price | Same model, different channel: $ per 1M tokens (billed or list), cheapest channel and the saving | `model_unit_cost_daily` |
| Budgets | Budget vs spend vs run-rate forecast per team env, runway | `budget_monthly` |
| Waste | Spend with no owner, no app, on retired keys or in non-prod; low cache hit; cheaper channels | `spend_daily`, `usage_daily`, `model_unit_cost_daily` |
| Attribution | How each cost line was tied to an app, and what still needs an owner | `spend_daily` |
| Trust | Usage API vs billing API reconciliation, data-quality checks, source freshness, month close and restatements | `reconciliation_daily`, `dq_results`, `pipeline_health`, `month_close`, `restatements` |
| Explore | Free pivot (up to three row dimensions × one column) with CSV export | `spend_daily` |

Every chart has a tooltip; clicking a bar, tile or cell filters by it.

## How it works

- **One load, client-side slicing.** The server reads each gold table in full (they are small aggregates) through Athena, encodes them column-wise (`lib/columnar.ts`) and sends them with the page. Filtering, grouping and comparing then happen in the browser (`lib/cube.ts`), so every interaction is instant and needs no query.
- **Server cache.** `lib/gold.ts` keeps the last load in memory and refreshes it in the background after `GOLD_CACHE_TTL_MS` (stale-while-revalidate); concurrent requests share one in-flight load. `/api/data` returns the same payload as JSON.
- **State in the URL.** View, date range, grain, comparison period, attribution basis, grouping, month and every dimension filter are URL parameters (`lib/filters.ts`), so a view can be bookmarked or shared and the back button works.
- **As of usage day vs current org.** Gold keeps each line's team, app and cost center as of the usage day and also the current ones. The toggle switches every view between them, so a reorg shows history either way without rebuilding anything.
- **Billed is the number of record.** Spend is billed USD after discounts; list cost is shown as context (discount KPI, list-price basis on Channels & price).
- **Exact drivers.** `gold.spend_monthly` splits each month's change per row into volume, price, new, stopped and other, and the rows add up exactly (checked by the `drivers_exact` data-quality check). Mix is derived in the dashboard as the per-row volume effect minus the aggregate volume effect (token change × the previous month's blended price).
- **Charts.** ECharts 6 through one wrapper (`components/echart.tsx`): it registers only the chart types used (tree-shaken), resizes with the container, respects reduced motion, and labels the canvas for screen readers.

## Code layout

```
src/
├── app/                 layout, page (loads gold or sample, renders <Dashboard>), api/data route, icon
├── components/
│   ├── dashboard.tsx    shell: navigation, header badges, filter state, view switch
│   ├── filter-bar.tsx   range, grain, comparison, attribution basis, dimension filters
│   ├── echart.tsx       chart wrapper and palette
│   ├── ui.tsx           cards, KPIs, tables, selects, segmented controls, badges
│   └── views/           one file per view, plus common.ts (shared series, decomposition, prices)
└── lib/
    ├── types.ts         gold row shapes and dimensions
    ├── athena.ts        Athena query runner (server only)
    ├── gold.ts          gold table loading, mapping and cache (server only)
    ├── sample.ts        deterministic sample dataset; monthlyFrom() mirrors spend_monthly.sql
    ├── columnar.ts      column-wise encoding of the payload
    ├── dataset.ts       payload decoding on the client
    ├── filters.ts       URL state, date windows, buckets
    ├── cube.ts          slice, group, sum, change
    ├── format.ts        USD, percent, tokens, $ per 1M, relative time
    └── use-now.ts       hydration-safe clock for relative times
```

React rules: no direct `useEffect` in components (only inside the chart wrapper's hook); the React Compiler is on, so there is no manual `useMemo` or `useCallback`.

## Not done yet

- Not deployed: it runs locally against the live lake. Deploying means a small container (or Lambda) with a read-only role on the gold namespace and the Athena workgroup, behind SSO.
- Request counts and reconciliation exist only for the direct vendors (OpenAI, Claude); the cloud channels need their monitoring metrics in the lake first.
