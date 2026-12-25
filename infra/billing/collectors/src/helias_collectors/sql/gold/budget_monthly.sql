-- Budget vs actual per team env and month (every team env in force that month, spend or
-- not), with a run-rate forecast for the current month. Budgets are as of the month's last
-- day (or today); team envs without a registry row that month still show their spend.
WITH months AS (
    SELECT m, least(last_day_of_month(m), current_date) AS as_of
    FROM (SELECT DISTINCT m FROM UNNEST(ARRAY[__MONTHS__]) AS t(m))
),
te_month AS (
    SELECT months.m, te.*
    FROM months
    JOIN __SILVER__.dim_team_env AS te
        ON te.valid_from <= months.as_of AND (te.valid_to IS NULL OR months.as_of < te.valid_to)
),
spend AS (
    SELECT usage_month AS m, team_env,
           arbitrary(team) AS team, arbitrary(department) AS department, arbitrary(sub_department) AS sub_department,
           arbitrary(cost_center) AS cost_center, arbitrary(env) AS env,
           sum(cost_usd) AS spend_usd, sum(list_cost_usd) AS list_spend_usd
    FROM __SILVER__.cost_line
    WHERE usage_month IN (__MONTHS__) AND team_env IS NOT NULL
    GROUP BY 1, 2
),
rows_ AS (
    SELECT t.m, t.team_env, t.team, t.department, t.sub_department, t.cost_center, t.env,
           CAST(t.monthly_budget_usd AS double) AS budget_usd,
           coalesce(s.spend_usd, 0e0) AS spend_usd, coalesce(s.list_spend_usd, 0e0) AS list_spend_usd
    FROM te_month AS t
    LEFT JOIN spend AS s ON s.m = t.m AND s.team_env = t.team_env
    UNION ALL
    SELECT s.m, s.team_env, s.team, s.department, s.sub_department, s.cost_center, s.env, 0e0, s.spend_usd, s.list_spend_usd
    FROM spend AS s
    WHERE NOT EXISTS (SELECT 1 FROM te_month AS t WHERE t.m = s.m AND t.team_env = s.team_env)
)
SELECT
    to_hex(md5(to_utf8(concat_ws('|', CAST(m AS varchar), team_env)))) AS grain_key,
    m AS usage_month,
    team_env, team, department, sub_department, cost_center, env,
    budget_usd, spend_usd, list_spend_usd,
    day_of_month(last_day_of_month(m)) AS days_in_month,
    CASE WHEN m = date_trunc('month', current_date) THEN day_of_month(current_date) ELSE day_of_month(last_day_of_month(m)) END AS days_elapsed,
    spend_usd / CASE WHEN m = date_trunc('month', current_date) THEN day_of_month(current_date) ELSE day_of_month(last_day_of_month(m)) END
        * day_of_month(last_day_of_month(m)) AS forecast_usd,
    spend_usd / nullif(budget_usd, 0) AS spend_pct_of_budget
FROM rows_
