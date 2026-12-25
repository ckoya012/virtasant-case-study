-- OpenAI Costs API: daily buckets, USD. Team env from the project, app from the API key.
-- quantity is tokens for token line items (token_type input / output / input_cached / input_cache_write_* / total).
SELECT
    CAST(bucket_start AS date) AS usage_date,
    'openai' AS provider,
    'openai' AS platform,
    project_id AS scope_id,
    api_key_id AS key_id,
    CAST(NULL AS varchar) AS resource_id,
    CAST(NULL AS varchar) AS tag_app_id,
    CAST(NULL AS varchar) AS tag_env,
    CAST(NULL AS varchar) AS tag_source,
    model AS model_raw,
    line_item AS charge_type,
    token_type AS token_type_raw,
    quantity AS usage_quantity,
    quantity_unit AS usage_unit,
    CASE WHEN quantity_unit = 'tokens' THEN quantity END AS tokens,
    amount AS cost,
    list_amount AS list_cost,  -- before discounts and complimentary tokens (amount can be 0)
    upper(currency) AS currency,
    'openai_costs' AS bronze_table,
    _row_key AS bronze_row_key,
    _source AS bronze_source,
    _row_key AS source_line_id,
    CAST(date_trunc('month', CAST(bucket_start AS date)) AS date) AS invoice_month
FROM __BRONZE__.openai_costs
WHERE CAST(bucket_start AS date) >= DATE '__FROM__' AND CAST(bucket_start AS date) < DATE '__TO__'
