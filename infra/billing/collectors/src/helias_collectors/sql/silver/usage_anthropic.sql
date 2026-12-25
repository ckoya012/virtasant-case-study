-- Claude Usage API: hourly. Cache writes (5m and 1h) and cache reads are separate from uncached input.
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
    CAST(coalesce(uncached_input_tokens, 0) AS double) AS input_tokens,
    CAST(coalesce(cache_read_input_tokens, 0) AS double) AS cached_input_tokens,
    CAST(coalesce(cache_creation_5m_input_tokens, 0) + coalesce(cache_creation_1h_input_tokens, 0) AS double) AS cache_write_tokens,
    CAST(coalesce(output_tokens, 0) AS double) AS output_tokens,
    CAST(coalesce(requests, 0) AS double) AS requests,
    'anthropic_usage' AS bronze_table,
    _row_key AS bronze_row_key,
    _source AS bronze_source,
    _row_key AS source_line_id
FROM __BRONZE__.anthropic_usage
WHERE CAST(bucket_start AS date) >= DATE '__FROM__' AND CAST(bucket_start AS date) < DATE '__TO__'
