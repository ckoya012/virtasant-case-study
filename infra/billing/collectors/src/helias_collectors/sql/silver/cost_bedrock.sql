-- AWS CUR 2.0: hourly lines, USD. Bedrock rows, including third-party models sold through
-- AWS Marketplace (Claude on Bedrock). Team env from the usage account; app from the inference
-- profile's app-id tag, else the calling key user's IAM principal tag. Tags reach CUR only once
-- activated as cost allocation tags (billing/components/cur_export.py).
-- Unvalidated until the first CUR delivery: a failure here excludes Bedrock, nothing else.
SELECT
    CAST(line_item_usage_start_date AS date) AS usage_date,
    'bedrock' AS provider,
    'aws' AS platform,
    line_item_usage_account_id AS scope_id,
    CAST(NULL AS varchar) AS key_id,
    line_item_resource_id AS resource_id,
    coalesce(element_at(resource_tags, 'user_app_id'), element_at(resource_tags, 'user_app-id'),
             element_at(resource_tags, 'iamPrincipal/app-id')) AS tag_app_id,
    coalesce(element_at(resource_tags, 'user_env'), element_at(resource_tags, 'accountTag/env')) AS tag_env,
    CASE
        WHEN coalesce(element_at(resource_tags, 'user_app_id'), element_at(resource_tags, 'user_app-id')) IS NOT NULL THEN 'resource-tag'
        WHEN element_at(resource_tags, 'iamPrincipal/app-id') IS NOT NULL THEN 'principal-tag'
    END AS tag_source,
    coalesce(element_at(product, 'model'), element_at(product, 'model_name'),
             regexp_extract(line_item_usage_type, '^[A-Z0-9]+-(.+?)-(input|output|cache)', 1), line_item_usage_type) AS model_raw,
    line_item_usage_type AS charge_type,
    line_item_usage_type AS token_type_raw,
    line_item_usage_amount AS usage_quantity,
    pricing_unit AS usage_unit,
    CASE WHEN lower(line_item_usage_type) LIKE '%token%' THEN line_item_usage_amount *
        CASE
            WHEN regexp_like(lower(coalesce(pricing_unit, '')), '1m|million') THEN 1e6
            WHEN regexp_like(lower(coalesce(pricing_unit, '')), '1k|thousand|1,000') THEN 1e3
            ELSE 1e0
        END
    END AS tokens,
    line_item_unblended_cost AS cost,
    -- Public on-demand price; 0 for Marketplace lines (Claude on Bedrock), where billed is the list price.
    coalesce(nullif(pricing_public_on_demand_cost, 0), line_item_unblended_cost) AS list_cost,
    upper(line_item_currency_code) AS currency,
    'aws_cur' AS bronze_table,
    CAST(NULL AS varchar) AS bronze_row_key,
    _source AS bronze_source,
    identity_line_item_id || '|' || identity_time_interval AS source_line_id,
    CAST(date_parse(billing_period || '-01', '%Y-%m-%d') AS date) AS invoice_month
FROM __BRONZE__.aws_cur
WHERE (line_item_product_code LIKE 'AmazonBedrock%' OR product_servicecode LIKE 'AmazonBedrock%'
       OR lower(coalesce(element_at(product, 'product_name'), '')) LIKE '%bedrock%')
  AND line_item_line_item_type <> 'Tax'
  AND billing_period >= substr('__FROM__', 1, 7) AND billing_period < substr('__TO__', 1, 7)
  AND CAST(line_item_usage_start_date AS date) >= DATE '__FROM__' AND CAST(line_item_usage_start_date AS date) < DATE '__TO__'
