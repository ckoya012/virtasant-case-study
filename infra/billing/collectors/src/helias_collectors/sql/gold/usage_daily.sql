-- Usage from the vendors' usage APIs (OpenAI, Claude): tokens by type and requests.
WITH current_app AS (  -- the team each app belongs to today
    SELECT app_id, team FROM __SILVER__.dim_app WHERE valid_to IS NULL
),
agg AS (
    SELECT
        usage_date, usage_month, provider AS channel, platform,
        CASE WHEN provider IN ('bedrock', 'azure-openai', 'vertex') THEN 'cloud' ELSE 'direct' END AS channel_type,
        team_env, team, department, sub_department, cost_center, env, app_id, app_short_name,
        model, model_vendor, model_family, attribution, key_retired,
        sum(input_tokens) AS input_tokens,
        sum(cached_input_tokens) AS cached_input_tokens,
        sum(cache_write_tokens) AS cache_write_tokens,
        sum(output_tokens) AS output_tokens,
        sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens) AS total_tokens,
        sum(requests) AS requests
    FROM __SILVER__.usage_line
    WHERE usage_month IN (__MONTHS__)
    GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18
)
SELECT
    to_hex(md5(to_utf8(concat_ws('|', CAST(g.usage_date AS varchar), g.channel, g.team_env, g.app_id, g.model,
        g.attribution, CAST(g.key_retired AS varchar), g.env, g.cost_center)))) AS grain_key,
    g.usage_date, g.usage_month, g.channel, g.platform, g.channel_type,
    g.team_env, g.team, g.department, g.sub_department, g.cost_center, g.env,
    coalesce(c.team_env, g.team_env) AS current_team_env,
    coalesce(c.department, g.department) AS current_department,
    coalesce(c.cost_center, g.cost_center) AS current_cost_center,
    g.app_id, g.app_short_name, g.model, g.model_vendor, g.model_family, g.attribution, g.key_retired,
    g.input_tokens, g.cached_input_tokens, g.cache_write_tokens, g.output_tokens, g.total_tokens, g.requests
FROM agg AS g
LEFT JOIN current_app AS ca ON ca.app_id = g.app_id
LEFT JOIN __SILVER__.dim_team_env AS c
    ON c.team = ca.team AND c.env = g.env AND c.valid_to IS NULL
