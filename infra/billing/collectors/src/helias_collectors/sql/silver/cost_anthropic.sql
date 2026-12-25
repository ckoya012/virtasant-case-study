-- Claude Cost API: hourly buckets. Amounts arrive in cents (bronze keeps them): /100 here.
-- The cost report has no token split (one line per workspace, key and model); tokens come from usage_line.
SELECT
    CAST(bucket_start AS date) AS usage_date,
    'anthropic' AS provider,
    'anthropic' AS platform,
    workspace_id AS scope_id,
    api_key_id AS key_id,
    CAST(NULL AS varchar) AS resource_id,
    CAST(NULL AS varchar) AS tag_app_id,
    CAST(NULL AS varchar) AS tag_env,
    CAST(NULL AS varchar) AS tag_source,
    model AS model_raw,
    'messages' AS charge_type,
    'mixed' AS token_type_raw,
    CAST(requests AS double) AS usage_quantity,
    'requests' AS usage_unit,
    CAST(NULL AS double) AS tokens,
    amount / 100e0 AS cost,
    list_amount / 100e0 AS list_cost,
    upper(currency) AS currency,
    'anthropic_cost' AS bronze_table,
    _row_key AS bronze_row_key,
    _source AS bronze_source,
    _row_key AS source_line_id,
    CAST(date_trunc('month', CAST(bucket_start AS date)) AS date) AS invoice_month
FROM __BRONZE__.anthropic_cost
WHERE CAST(bucket_start AS date) >= DATE '__FROM__' AND CAST(bucket_start AS date) < DATE '__TO__'
