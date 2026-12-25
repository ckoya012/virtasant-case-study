-- One rate per currency per calendar day: the last Bank of Canada rate published on or before
-- the day (weekends, holidays; at most 14 days back), plus USD = 1. Rebuilt whole (small).
WITH bounds AS (
    SELECT min(rate_date) AS first_day FROM __BRONZE__.fx_rates
),
days AS (
    SELECT CAST(t.d AS date) AS d
    FROM bounds CROSS JOIN UNNEST(sequence(bounds.first_day, current_date, INTERVAL '1' DAY)) AS t(d)
),
carried AS (
    SELECT r.currency, days.d AS rate_date,
           max_by(r.units_per_usd, r.rate_date) AS units_per_usd,
           max(r.rate_date) AS published_date
    FROM days
    JOIN __BRONZE__.fx_rates AS r ON r.rate_date <= days.d AND r.rate_date > days.d - INTERVAL '14' DAY
    GROUP BY 1, 2
)
SELECT currency, rate_date, units_per_usd, published_date, published_date <> rate_date AS carried_forward
FROM carried
UNION ALL
SELECT 'USD', d, 1e0, d, false FROM days
