-- Spend: one row per day x channel x team env x app x model x token type x attribution.
-- cost_unconverted holds billing-currency cost that had no FX rate (should stay 0).
-- list_cost_usd is the price before discounts, credits and free tiers; discount_usd the difference.
SELECT
    usage_date,
    date_trunc('month', usage_date) AS usage_month,
    provider AS channel,
    platform,
    CASE WHEN provider IN ('bedrock', 'azure-openai', 'vertex') THEN 'cloud' ELSE 'direct' END AS channel_type,
    team_env, team, department, sub_department, cost_center, env,
    app_id, app_short_name,
    model, model_vendor, token_type,
    attribution,
    key_retired,
    sum(cost_usd) AS cost_usd,
    sum(list_cost_usd) AS list_cost_usd,
    sum(list_cost_usd) - sum(cost_usd) AS discount_usd,
    sum(CASE WHEN cost_usd IS NULL THEN cost ELSE 0e0 END) AS cost_unconverted,
    sum(tokens) AS tokens,
    count(*) AS line_count
FROM __SILVER__.cost_line
WHERE usage_date >= DATE '__SINCE__'
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18
