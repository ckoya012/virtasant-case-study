-- Cloud Billing detailed export: billing currency, net of credits. Gemini (AI Studio) and
-- Vertex AI rows only. Team env from the project; app from Vertex request labels, else the
-- AI Studio app project (dim_scope). Model from the SKU text ("Gemini 3.5 Flash Lite Input ...").
SELECT
    CAST(usage_start_time AS date) AS usage_date,
    CASE WHEN service_description = 'Vertex AI' THEN 'vertex' ELSE 'gemini' END AS provider,
    'gcp' AS platform,
    project_id AS scope_id,
    CAST(NULL AS varchar) AS key_id,
    resource_name AS resource_id,
    json_extract_scalar(labels, '$["app-id"]') AS tag_app_id,
    json_extract_scalar(labels, '$.env') AS tag_env,
    CASE WHEN json_extract_scalar(labels, '$["app-id"]') IS NOT NULL THEN 'request-label' END AS tag_source,
    coalesce(regexp_extract(sku_description, '(?i)(gemini|gemma|imagen|veo|claude)[ -][0-9.]+( (flash|pro|lite|carbon|neon|ultra|nano|haiku|sonnet|opus))*'), sku_description) AS model_raw,
    sku_description AS charge_type,
    sku_description AS token_type_raw,
    usage_amount AS usage_quantity,
    usage_unit,
    -- One unit is one token, though the export calls it a request. Most Vertex SKUs don't say "token"
    -- ("Gemini 3.8 Flash Global Text Input - Predictions"). Cache storage is billed by the hour.
    CASE WHEN NOT regexp_like(sku_description, '(?i)storage')
          AND regexp_like(sku_description, '(?i)token|^(gemini|gemma|claude).*(input|output|caching)')
         THEN usage_amount END AS tokens,
    coalesce(cost, 0) + coalesce(credits_amount, 0) AS cost,
    coalesce(cost, 0) AS list_cost,  -- before credits (free tier, promotions)
    upper(currency) AS currency,
    'gcp_billing' AS bronze_table,
    _row_key AS bronze_row_key,
    _source AS bronze_source,
    _row_key AS source_line_id,
    CAST(date_parse(invoice_month || '01', '%Y%m%d') AS date) AS invoice_month
FROM __BRONZE__.gcp_billing
WHERE (service_description IN ('Vertex AI', 'Gemini API', 'Generative Language API') OR service_description LIKE '%Gemini%')
  AND CAST(usage_start_time AS date) >= DATE '__FROM__' AND CAST(usage_start_time AS date) < DATE '__TO__'
