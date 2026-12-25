-- Usage from the vendors' usage APIs (OpenAI, Claude): tokens by type and requests.
SELECT
    usage_date,
    date_trunc('month', usage_date) AS usage_month,
    provider AS channel,
    platform,
    CASE WHEN provider IN ('bedrock', 'azure-openai', 'vertex') THEN 'cloud' ELSE 'direct' END AS channel_type,
    team_env, team, department, sub_department, cost_center, env,
    app_id, app_short_name,
    model, model_vendor,
    attribution,
    key_retired,
    sum(input_tokens) AS input_tokens,
    sum(cached_input_tokens) AS cached_input_tokens,
    sum(cache_write_tokens) AS cache_write_tokens,
    sum(output_tokens) AS output_tokens,
    sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens) AS total_tokens,
    sum(requests) AS requests
FROM __SILVER__.usage_line
WHERE usage_date >= DATE '__SINCE__'
GROUP BY 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17
