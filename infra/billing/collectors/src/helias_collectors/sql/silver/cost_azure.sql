-- Azure Cost Management FOCUS 1.0: daily, billing currency. AI and Machine Learning rows only.
-- Team env from the subscription; app and model from the Foundry resource's tags (app-id,
-- deployment), else the app id in the resource name. Token meters count single tokens.
SELECT
    CAST(ChargePeriodStart AS date) AS usage_date,
    'azure-openai' AS provider,
    'azure' AS platform,
    regexp_extract(SubAccountId, '/subscriptions/([^/]+)', 1) AS scope_id,
    CAST(NULL AS varchar) AS key_id,
    ResourceName AS resource_id,
    coalesce(json_extract_scalar(Tags, '$["app-id"]'), regexp_extract(ResourceName, '^hl--(app[0-9]+)--', 1)) AS tag_app_id,
    json_extract_scalar(Tags, '$.env') AS tag_env,
    CASE WHEN json_extract_scalar(Tags, '$["app-id"]') IS NOT NULL THEN 'resource-tag' ELSE 'resource-name' END AS tag_source,
    coalesce(json_extract_scalar(Tags, '$.deployment'), x_SkuMeterName) AS model_raw,
    x_SkuMeterName AS charge_type,
    x_SkuMeterName AS token_type_raw,
    CAST(ConsumedQuantity AS double) AS usage_quantity,
    ConsumedUnit AS usage_unit,
    CASE WHEN lower(x_SkuMeterName) LIKE '%token%' THEN CAST(ConsumedQuantity AS double) END AS tokens,
    CAST(BilledCost AS double) AS cost,
    CAST(ListCost AS double) AS list_cost,
    upper(BillingCurrency) AS currency,
    'azure_costs' AS bronze_table,
    CAST(NULL AS varchar) AS bronze_row_key,
    _source AS bronze_source,
    to_hex(md5(to_utf8(concat_ws('|', CAST(ChargePeriodStart AS varchar), CAST(ChargePeriodEnd AS varchar), ResourceId, x_SkuMeterId, SkuPriceId, ChargeCategory, ChargeFrequency, x_SkuOrderId, CAST(PricingQuantity AS varchar), CAST(BilledCost AS varchar), Tags)))) || '|' || CAST(row_number() OVER (PARTITION BY ChargePeriodStart, ResourceId, x_SkuMeterId, SkuPriceId, ChargeCategory, ChargeFrequency, x_SkuOrderId, PricingQuantity, BilledCost, Tags ORDER BY BilledCost) AS varchar) AS source_line_id,
    CAST(date_trunc('month', CAST(BillingPeriodStart AS date)) AS date) AS invoice_month
FROM __BRONZE__.azure_costs
WHERE ServiceCategory = 'AI and Machine Learning'
  AND CAST(ChargePeriodStart AS date) >= DATE '__FROM__' AND CAST(ChargePeriodStart AS date) < DATE '__TO__'
