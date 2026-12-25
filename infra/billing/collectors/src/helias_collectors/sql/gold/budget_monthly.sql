-- Budget vs actual per team env and month (every team env, spend or not), with a run-rate
-- forecast for the current month. Team envs that left the registry still show their spend.
WITH months AS (
    SELECT DISTINCT CAST(date_trunc('month', d) AS date) AS m
    FROM UNNEST(sequence(DATE '__SINCE__', current_date, INTERVAL '1' DAY)) AS t(d)
),
spend AS (
    SELECT date_trunc('month', usage_date) AS m, team_env,
           arbitrary(team) AS team, arbitrary(cost_center) AS cost_center, arbitrary(env) AS env,
           sum(cost_usd) AS spend_usd
    FROM __SILVER__.cost_line
    WHERE usage_date >= DATE '__SINCE__' AND team_env IS NOT NULL
    GROUP BY 1, 2
),
rows_ AS (
    SELECT months.m, te.team_env, te.team, te.department, te.sub_department, te.cost_center, te.env,
           CAST(te.monthly_budget_usd AS double) AS budget_usd, coalesce(s.spend_usd, 0e0) AS spend_usd
    FROM months
    CROSS JOIN __SILVER__.dim_team_env AS te
    LEFT JOIN spend AS s ON s.m = months.m AND s.team_env = te.team_env
    UNION ALL
    SELECT s.m, s.team_env, s.team, CAST(NULL AS varchar), CAST(NULL AS varchar), s.cost_center, s.env, 0e0, s.spend_usd
    FROM spend AS s
    WHERE s.team_env NOT IN (SELECT team_env FROM __SILVER__.dim_team_env)
)
SELECT
    m AS usage_month,
    team_env, team, department, sub_department, cost_center, env,
    budget_usd,
    spend_usd,
    day_of_month(last_day_of_month(m)) AS days_in_month,
    CASE WHEN m = date_trunc('month', current_date) THEN day_of_month(current_date) ELSE day_of_month(last_day_of_month(m)) END AS days_elapsed,
    spend_usd / CASE WHEN m = date_trunc('month', current_date) THEN day_of_month(current_date) ELSE day_of_month(last_day_of_month(m)) END
        * day_of_month(last_day_of_month(m)) AS forecast_usd,
    spend_usd / nullif(budget_usd, 0) AS spend_pct_of_budget
FROM rows_
