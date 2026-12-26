# Helias AI spend dashboard

An interactive Next.js dashboard over the gold layer of the billing lakehouse (`infra/billing`). It answers one question per view: where AI money goes, why it moved, what it buys, and whether the numbers can be trusted.

## Run it

Requires Bun and Node ≥ 22.12 (Turbopack). Run from this directory:

```sh
bun install
bun run dev                     # http://localhost:3000
```

It needs AWS credentials that can run Athena in the `helias-billing` workgroup, e.g. `AWS_PROFILE=helias-deployer bun run dev`, and shows one dataset: the live gold tables, cached on the server. History before each provider's first real day is backfilled mock data run through the real pipeline (`infra/billing/collectors/.../backfill.py`); the header says up to which day, and the Trust view lists it per channel. If the load fails, the page says why rather than showing zeros.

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
| Spend patterns | When does spend happen? Heatmap of spend, tokens or requests per day by calendar week, month or any dimension against day of week, day of month or month; busiest and quietest weekday, weekend share, peak day | `spend_daily`, `usage_daily` |
| Channels & price | Same model, different channel: $ per 1M tokens (billed or list), cheapest channel and the saving | `model_unit_cost_daily` |
| Budgets | Budget vs spend vs run-rate forecast per team env, runway | `budget_monthly` |
| Waste | Spend with no owner, no app, on retired keys or in non-prod; low cache hit; cheaper channels | `spend_daily`, `usage_daily`, `model_unit_cost_daily` |
| Attribution | How each cost line was tied to an app, and what still needs an owner | `spend_daily` |
| Trust | Usage API vs billing API reconciliation, data-quality checks, source freshness, month close and restatements | `reconciliation_daily`, `dq_results`, `pipeline_health`, `month_close`, `restatements` |
| Explore | Free pivot (up to three row dimensions × one column) with CSV export | `spend_daily` |

Every chart has a tooltip; clicking a bar, tile or cell filters by it.

## How it works

- **One load, client-side slicing.** The server reads each gold table in full (they are small aggregates) through Athena, encodes them column-wise (`lib/columnar.ts`) and sends them with the page. Filtering, grouping and comparing then happen in the browser (`lib/cube.ts`), so every interaction is instant and needs no query.
- **Reading Athena.** Results are read as the CSV Athena writes to S3, in one download (paging `GetQueryResults` 1,000 rows at a time takes minutes on two years of gold); the column types come from the query metadata.
- **No round trip for a filter.** Filters and views only re-slice data already in the browser, so they change the URL through the History API (which Next keeps in sync with `useSearchParams`); the decoded dataset is cached per payload.
- **Server cache.** `lib/gold.ts` keeps the last load in memory and refreshes it in the background after `GOLD_CACHE_TTL_MS` (stale-while-revalidate); concurrent requests share one in-flight load. `/api/data` returns the same payload as JSON.
- **Times.** Timestamps (data freshness, source ages) show in the viewer's own locale and time zone with a relative age ("3m ago"), rendered after hydration (`lib/use-now.ts`) so server and browser HTML match; usage days stay UTC calendar days, as in the lake.
- **State in the URL.** View, date range, grain, comparison period, attribution basis, grouping, month and every dimension filter are URL parameters (`lib/filters.ts`), so a view can be bookmarked or shared and the back button works.
- **As of usage day vs current org.** Gold keeps each line's team, app and cost center as of the usage day and also the current ones. The toggle switches every view between them, so a reorg shows history either way without rebuilding anything.
- **Billed is the number of record.** Spend is billed USD after discounts; list cost is shown as context (discount KPI, list-price basis on Channels & price).
- **Exact drivers.** `gold.spend_monthly` splits each month's change per row into volume, price, new, stopped and other, and the rows add up exactly (checked by the `drivers_exact` data-quality check). Mix is derived in the dashboard as the per-row volume effect minus the aggregate volume effect (token change × the previous month's blended price).
- **UI.** shadcn/ui on Radix primitives (`src/components/ui/`, generated by the shadcn CLI and not hand-edited; Biome skips it), designed after Apple's own apps: the system font (San Francisco on Apple devices) with size-specific tracking, white grouped surfaces on the system grey, hairline separators instead of shadows, one accent (system blue) for selection and the main data, an iOS segmented control, a macOS-style sidebar, and translucent material on the sticky filter bar. Headline figures share one hairline-divided strip; colour on a change means good or bad, never just up or down. Controls respond on press, popovers grow from their trigger on a critically damped spring, and `prefers-reduced-motion` / `prefers-reduced-transparency` turn motion and blur off. Views compose the blocks in `components/blocks.tsx` and the tokens in `app/globals.css`, never raw colours. axe-core reports no violations on any view, and the tasteskill app-screen inspector passes every view (the remaining note, cards of different heights in a row, is deliberate: cards take their content's height rather than stretch around empty space).
- **Filters.** Grouped as Organisation, Provider, Model and Ownership. Each is a searchable multi-select (Radix popover + cmdk) whose options are faceted: they show only values that exist under the other active filters, with the spend of each, so choosing a department narrows the team and app lists. Options carry context (an app's id and team, a team's department), and every list has Select all and Clear. Active filters show as one removable chip per dimension; on small screens they move into a Filters sheet.
- **Chart types.** Every stacked time series (spend over time, attribution, tokens, requests) has an icon picker: stacked bars, lines, stacked area, share of total (100%) and a donut of the period's totals. Each card's choice is its own URL parameter (`chart-<card id>`). Heatmap cells are the average per day (a cell's total over the calendar days in it), so a team × Monday cell compares with a calendar day; gold is daily, so there is no hour of day.
- **Charts.** ECharts 6 through one wrapper (`components/echart.tsx`): it registers only the chart types used (tree-shaken), resizes with the container, respects reduced motion, and labels the canvas for screen readers.

## Code layout

```
src/
├── app/                 layout, page (loads gold, renders <Dashboard>), api/data route, icon
├── components/
│   ├── dashboard.tsx    shell: sidebar and mobile sheet navigation, header badges, filter state, view switch
│   ├── filter-bar.tsx   range, grain, comparison, attribution basis, grouped faceted filters
│   ├── echart.tsx       chart wrapper and palette
│   ├── blocks.tsx       cards, KPIs, tables, selects, toggle groups, badges (on shadcn/ui)
│   ├── ui/              shadcn/ui components (Radix), generated
│   └── views/           one file per view, plus common.ts (shared series, decomposition, prices)
└── lib/
    ├── types.ts         gold row shapes and dimensions
    ├── athena.ts        Athena query runner (server only)
    ├── gold.ts          gold table loading, mapping and cache (server only)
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
