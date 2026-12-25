-- Price for the same work: USD per million tokens per day x channel x canonical model.
-- Tokens are the billed quantity where the bill counts tokens, else the usage API's count.
-- list_usd_per_mtok compares channels even when one gives the work away (free tiers, credits).
WITH c AS (
    SELECT usage_date, usage_month, provider, model, model_vendor, model_family,
           sum(cost_usd) AS cost_usd,
           sum(list_cost_usd) AS list_cost_usd,
           sum(tokens) AS billed_tokens,
           sum(CASE WHEN token_type = 'input' THEN cost_usd END) AS input_cost_usd,
           sum(CASE WHEN token_type = 'input' THEN tokens END) AS input_tokens,
           sum(CASE WHEN token_type = 'output' THEN cost_usd END) AS output_cost_usd,
           sum(CASE WHEN token_type = 'output' THEN tokens END) AS output_tokens
    FROM __SILVER__.cost_line
    WHERE usage_month IN (__MONTHS__)
    GROUP BY 1, 2, 3, 4, 5, 6
),
u AS (
    SELECT usage_date, provider, model,
           sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens) AS usage_tokens,
           sum(requests) AS requests
    FROM __SILVER__.usage_line
    WHERE usage_month IN (__MONTHS__)
    GROUP BY 1, 2, 3
)
SELECT
    to_hex(md5(to_utf8(concat_ws('|', CAST(c.usage_date AS varchar), c.provider, c.model)))) AS grain_key,
    c.usage_date,
    c.usage_month,
    c.provider AS channel,
    CASE WHEN c.provider IN ('bedrock', 'azure-openai', 'vertex') THEN 'cloud' ELSE 'direct' END AS channel_type,
    c.model, c.model_vendor, c.model_family,
    c.cost_usd,
    c.list_cost_usd,
    c.billed_tokens,
    u.usage_tokens,
    coalesce(nullif(c.billed_tokens, 0), u.usage_tokens) AS tokens,
    u.requests,
    c.cost_usd / nullif(coalesce(nullif(c.billed_tokens, 0), u.usage_tokens), 0) * 1e6 AS usd_per_mtok,
    c.list_cost_usd / nullif(coalesce(nullif(c.billed_tokens, 0), u.usage_tokens), 0) * 1e6 AS list_usd_per_mtok,
    c.input_cost_usd / nullif(c.input_tokens, 0) * 1e6 AS input_usd_per_mtok,
    c.output_cost_usd / nullif(c.output_tokens, 0) * 1e6 AS output_usd_per_mtok,
    c.cost_usd / nullif(u.requests, 0) AS usd_per_request
FROM c
LEFT JOIN u ON u.usage_date = c.usage_date AND u.provider = c.provider AND u.model = c.model
