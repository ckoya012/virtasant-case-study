-- Trust: the vendor's usage API against its billing API for the same day, team env and model.
-- OpenAI is compared on tokens, Claude on requests (its cost report has no token split).
WITH u AS (
    SELECT usage_date, provider, team_env, model,
           sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens) AS tokens,
           sum(requests) AS requests
    FROM __SILVER__.usage_line
    WHERE usage_month IN (__MONTHS__)
    GROUP BY 1, 2, 3, 4
),
b AS (
    SELECT usage_date, provider, team_env, model,
           sum(tokens) AS tokens,
           sum(CASE WHEN usage_unit = 'requests' THEN usage_quantity END) AS requests,
           sum(cost_usd) AS cost_usd
    FROM __SILVER__.cost_line
    WHERE usage_month IN (__MONTHS__) AND provider IN ('openai', 'anthropic')
    GROUP BY 1, 2, 3, 4
),
j AS (
    SELECT
        coalesce(u.usage_date, b.usage_date) AS usage_date,
        coalesce(u.provider, b.provider) AS channel,
        coalesce(u.team_env, b.team_env) AS team_env,
        coalesce(u.model, b.model) AS model,
        CASE WHEN coalesce(u.provider, b.provider) = 'anthropic' THEN 'requests' ELSE 'tokens' END AS metric,
        CASE WHEN coalesce(u.provider, b.provider) = 'anthropic' THEN u.requests ELSE u.tokens END AS usage_api_value,
        CASE WHEN coalesce(u.provider, b.provider) = 'anthropic' THEN b.requests ELSE b.tokens END AS billing_value,
        b.cost_usd
    FROM u
    FULL OUTER JOIN b
        ON b.usage_date = u.usage_date AND b.provider = u.provider AND b.model = u.model
        AND coalesce(b.team_env, '') = coalesce(u.team_env, '')
)
SELECT
    to_hex(md5(to_utf8(concat_ws('|', CAST(usage_date AS varchar), channel, team_env, model, metric)))) AS grain_key,
    usage_date, CAST(date_trunc('month', usage_date) AS date) AS usage_month, channel, team_env, model, metric,
    usage_api_value, billing_value,
    coalesce(billing_value, 0) - coalesce(usage_api_value, 0) AS delta,
    (coalesce(billing_value, 0) - coalesce(usage_api_value, 0)) / nullif(usage_api_value, 0) AS delta_pct,
    cost_usd,
    CASE
        WHEN usage_date >= current_date THEN 'provisional'  -- providers are still filling today in
        WHEN usage_api_value IS NULL THEN 'billing_only'
        WHEN billing_value IS NULL THEN 'usage_only'
        WHEN abs(coalesce(billing_value, 0) - usage_api_value) <= greatest(1e0, 0.02 * usage_api_value) THEN 'match'
        ELSE 'mismatch'
    END AS status
FROM j
WHERE channel IN ('openai', 'anthropic')
