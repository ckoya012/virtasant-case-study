-- Spend: one row per day x channel x team env x app x model x token type x attribution.
-- Attribution is as of the usage day; current_* is where that app's team sits today.
-- list_cost_usd is the price before discounts, credits and free tiers; discount_usd the difference.
-- cost_unconverted holds billing-currency cost that had no FX rate (must stay 0: a DQ check).
WITH current_app AS (  -- the team each app belongs to today
    SELECT app_id, team FROM __SILVER__.dim_app WHERE valid_to IS NULL
),
agg AS (
    SELECT
        usage_date, usage_month, provider AS channel, platform,
        CASE WHEN provider IN ('bedrock', 'azure-openai', 'vertex') THEN 'cloud' ELSE 'direct' END AS channel_type,
        team_env, team, department, sub_department, cost_center, env, app_id, app_short_name,
        model, model_vendor, model_family, token_type, attribution, key_retired,
        sum(cost_usd) AS cost_usd,
        sum(list_cost_usd) AS list_cost_usd,
        sum(CASE WHEN cost_usd IS NULL THEN cost ELSE 0e0 END) AS cost_unconverted,
        sum(tokens) AS tokens,
        count(*) AS line_count
    FROM __SILVER__.cost_line
    WHERE usage_month IN (__MONTHS__)
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19
)
SELECT
    to_hex(md5(to_utf8(concat_ws('|', CAST(g.usage_date AS varchar), g.channel, g.team_env, g.app_id, g.model,
        g.token_type, g.attribution, CAST(g.key_retired AS varchar), g.env, g.cost_center)))) AS grain_key,
    g.usage_date, g.usage_month, g.channel, g.platform, g.channel_type,
    g.team_env, g.team, g.department, g.sub_department, g.cost_center, g.env,
    coalesce(c.team_env, g.team_env) AS current_team_env,
    coalesce(c.department, g.department) AS current_department,
    coalesce(c.cost_center, g.cost_center) AS current_cost_center,
    g.app_id, g.app_short_name, g.model, g.model_vendor, g.model_family, g.token_type, g.attribution, g.key_retired,
    g.cost_usd, g.list_cost_usd, g.list_cost_usd - g.cost_usd AS discount_usd, g.cost_unconverted, g.tokens, g.line_count
FROM agg AS g
LEFT JOIN current_app AS ca ON ca.app_id = g.app_id
LEFT JOIN __SILVER__.dim_team_env AS c
    ON c.team = ca.team AND c.env = g.env AND c.valid_to IS NULL
