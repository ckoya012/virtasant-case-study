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
| Sample | `?source=sample`, or the Live/Sample switch in the header | 24 calendar months of deterministic mock history in the gold shapes, badged "Sample data" (see below) |

If the live load fails, the page says why and links to sample mode.

The sample never touches the lake: mock spend in the real bronze/silver/gold tables would be reported by the quality checks, reconciliation and month close as fact. It follows a fashion retailer's year rather than a straight line, so trends, spikes and troughs can be explored (`src/lib/sample.ts`, `demand()`):

| Spikes | Troughs and steps down |
|---|---|
| Black Friday / Cyber week every November (search, fit-advisor, care-bot) | the post-holiday budget freeze in February |
| the January returns wave (returns-ai ×2.5, care-bot) | the August lull |
| fashion weeks in February and September (trend-radar, sketch-gen) | design's quiet December |
| campaign copy before Black Friday and the spring launch (copywriter) | store-assist paused for six weeks |
| month and quarter-end close (invoice-ai); quarterly planning (demand-ai) | prompt caching rolled out in the gateway (cost per token falls) |
| a runaway retry loop in the LLM gateway (nine days at ×4) | copywriter moving gpt-4o → gpt-4.1-mini; Gemini 2.5 Pro cut by 40% (price effects) |

Apps launch at different points across the two years and ramp in over a month; budgets are set per year from each team's median month plus 20%, so ordinary months land under budget and the spikes break through. Use the *Last 12 months* or *Last 24 months* range with the monthly grain, or *Same period last year* as the comparison, to see it.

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
- **UI.** shadcn/ui on Radix primitives (`src/components/ui/`, generated by the shadcn CLI and not hand-edited; Biome skips it), designed after Apple's own apps: the system font (San Francisco on Apple devices) with size-specific tracking, white grouped surfaces on the system grey, hairline separators instead of shadows, one accent (system blue) for selection and the main data, an iOS segmented control, a macOS-style sidebar, and translucent material on the sticky filter bar. Headline figures share one hairline-divided strip; colour on a change means good or bad, never just up or down. Controls respond on press, popovers grow from their trigger on a critically damped spring, and `prefers-reduced-motion` / `prefers-reduced-transparency` turn motion and blur off. Views compose the blocks in `components/blocks.tsx` and the tokens in `app/globals.css`, never raw colours. axe-core reports no violations on any view, and the tasteskill app-screen inspector passes every view (the remaining note, cards of different heights in a row, is deliberate: cards take their content's height rather than stretch around empty space).
- **Filters.** Grouped as Organisation, Provider, Model and Ownership. Each is a searchable multi-select (Radix popover + cmdk) whose options are faceted: they show only values that exist under the other active filters, with the spend of each, so choosing a department narrows the team and app lists. Options carry context (an app's id and team, a team's department), and every list has Select all and Clear. Active filters show as one removable chip per dimension; on small screens they move into a Filters sheet.
- **Charts.** ECharts 6 through one wrapper (`components/echart.tsx`): it registers only the chart types used (tree-shaken), resizes with the container, respects reduced motion, and labels the canvas for screen readers.

## Code layout

```
src/
├── app/                 layout, page (loads gold or sample, renders <Dashboard>), api/data route, icon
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
