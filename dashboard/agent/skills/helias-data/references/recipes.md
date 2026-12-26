# SQL recipes

DuckDB SQL over the snapshot. Dates are DATE values: compare with `DATE '2026-11-01'`, use `date_trunc('month', usage_date)`, `usage_date >= DATE '2026-12-01' - INTERVAL 30 DAY`, `dayname(usage_date)`, `isodow(usage_date)` (1 = Monday). Round money with `round(x, 2)`. The newest day with data: `(SELECT max(usage_date) FROM gold.spend_daily)`.

## Spend by a dimension over a period

```sql
SELECT team, round(sum(cost_usd), 2) AS spend_usd
FROM gold.spend_daily
WHERE usage_month = DATE '2026-11-01'
GROUP BY 1 ORDER BY 2 DESC;
```

## Month-over-month spend and growth

```sql
SELECT usage_month, round(sum(cost_usd), 2) AS spend_usd,
       round(sum(cost_usd) / lag(sum(cost_usd)) OVER (ORDER BY usage_month) - 1, 4) AS growth
FROM gold.spend_daily GROUP BY 1 ORDER BY 1;
```

## Last N days relative to the newest data

```sql
WITH latest AS (SELECT max(usage_date) AS d FROM gold.spend_daily)
SELECT app_short_name, round(sum(cost_usd), 2) AS spend_usd
FROM gold.spend_daily, latest
WHERE usage_date > latest.d - INTERVAL 30 DAY
GROUP BY 1 ORDER BY 2 DESC LIMIT 10;
```

## Why spend changed (drivers)

```sql
SELECT round(sum(prev_spend_usd), 2) AS prev, round(sum(volume_usd), 2) AS volume, round(sum(price_usd), 2) AS price,
       round(sum(new_usd), 2) AS new, round(sum(stopped_usd), 2) AS stopped, round(sum(other_usd), 2) AS other,
       round(sum(spend_usd), 2) AS now
FROM gold.spend_monthly WHERE usage_month = DATE '2026-11-01';
```
Group by model or app to name what drove each part.

## Budgets: who is over

```sql
SELECT team_env, budget_usd, round(spend_usd, 2) AS spend_usd, round(forecast_usd, 2) AS forecast_usd,
       round(forecast_usd / nullif(budget_usd, 0), 3) AS forecast_pct
FROM gold.budget_monthly
WHERE usage_month = (SELECT max(usage_month) FROM gold.budget_monthly)
ORDER BY forecast_pct DESC;
```

## Price of the same model on each channel

```sql
SELECT model, channel, round(sum(cost_usd) / nullif(sum(tokens), 0) * 1e6, 3) AS usd_per_mtok
FROM gold.model_unit_cost_daily
WHERE usage_month >= DATE '2026-10-01'
GROUP BY 1, 2 HAVING sum(tokens) > 0 ORDER BY 1, 3;
```

## Tokens across all channels

```sql
SELECT channel, sum(tokens) AS tokens FROM gold.spend_daily WHERE channel <> 'anthropic' GROUP BY 1
UNION ALL
SELECT channel, sum(total_tokens) FROM gold.usage_daily WHERE channel = 'anthropic' GROUP BY 1;
```

## Day of week pattern

```sql
SELECT dayname(usage_date) AS weekday, isodow(usage_date) AS n,
       round(sum(cost_usd) / count(DISTINCT usage_date), 2) AS avg_spend_per_day
FROM gold.spend_daily GROUP BY 1, 2 ORDER BY 2;
```

## Model adoption: when each model first appeared

```sql
SELECT model, channel, min(usage_date) AS first_day, round(sum(cost_usd), 2) AS spend_usd
FROM gold.spend_daily GROUP BY 1, 2 ORDER BY 3;
```

## Unowned spend

```sql
SELECT team_env, channel, attribution, round(sum(cost_usd), 2) AS spend_usd
FROM gold.spend_daily WHERE attribution IN ('team-scope', 'unattributed')
GROUP BY 1, 2, 3 ORDER BY 4 DESC;
```

## Evidence: the lines behind a number

```sql
SELECT usage_date, provider, model_raw, token_type, tokens, cost, currency, cost_usd, bronze_source
FROM silver.cost_line
WHERE app_short_name = 'search' AND usage_date = DATE '2026-11-27'
ORDER BY cost_usd DESC LIMIT 20;
```

## Real data only (no mock history)

```sql
SELECT provider, min(usage_date) AS first_real_day, round(sum(cost_usd), 2) AS spend_usd
FROM silver.cost_line WHERE bronze_source NOT LIKE 'backfill/%' GROUP BY 1;
```
