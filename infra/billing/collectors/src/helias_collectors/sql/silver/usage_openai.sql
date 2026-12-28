-- OpenAI Usage API: hourly. input_tokens INCLUDES cache reads and writes; split so input_tokens is
-- uncached (the same meaning as Anthropic's uncached_input_tokens). Cache writes are only in raw,
-- which the mock history doesn't have.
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
    CAST(coalesce(input_tokens, 0) - coalesce(input_cached_tokens, 0)
         - coalesce(CAST(json_extract_scalar(raw, '$.input_cache_write_tokens') AS bigint), 0) AS double) AS input_tokens,
    CAST(coalesce(input_cached_tokens, 0) AS double) AS cached_input_tokens,
    CAST(coalesce(CAST(json_extract_scalar(raw, '$.input_cache_write_tokens') AS bigint), 0) AS double) AS cache_write_tokens,
    CAST(coalesce(output_tokens, 0) AS double) AS output_tokens,
    CAST(coalesce(num_model_requests, 0) AS double) AS requests,
    'openai_usage' AS bronze_table,
    _row_key AS bronze_row_key,
    _source AS bronze_source,
    _row_key AS source_line_id
FROM __BRONZE__.openai_usage
WHERE CAST(bucket_start AS date) >= DATE '__FROM__' AND CAST(bucket_start AS date) < DATE '__TO__'
