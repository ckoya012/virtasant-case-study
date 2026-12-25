-- Month over month: one row per month x channel x team env x app x model, zero-filled against
-- the previous month (FULL OUTER JOIN), so something present in only one of the two months
-- is `new` or `stopped`, never dropped. Org attributes ride along but are not identity: a
-- reorganisation doesn't fake a stop and a start.
--   continuing: volume_usd = (tokens - prev_tokens) * prev_price; price_usd = tokens * (price - prev_price)
--               (other_usd when either month lacks token data)
--   new: new_usd = spend; stopped: stopped_usd = -prev_spend
-- volume + price + new + stopped + other = spend - prev_spend, exactly, on every row. Mix is an
-- aggregate effect: (sum of row volumes) - (total token change x blended previous price).
WITH months AS (
    SELECT m FROM UNNEST(ARRAY[__MONTHS__]) AS t(m)
),
wanted AS (
    SELECT m FROM months UNION SELECT CAST(date_add('month', -1, m) AS date) FROM months
),
cost AS (
    SELECT usage_month AS m, provider, team_env, app_id, model,
           arbitrary(team) AS team, arbitrary(department) AS department, arbitrary(sub_department) AS sub_department,
           arbitrary(cost_center) AS cost_center, arbitrary(env) AS env, arbitrary(app_short_name) AS app_short_name,
           arbitrary(model_vendor) AS model_vendor, arbitrary(model_family) AS model_family,
           sum(cost_usd) AS usd, sum(list_cost_usd) AS lusd, sum(coalesce(tokens, 0e0)) AS billed_tokens
    FROM __SILVER__.cost_line
    WHERE usage_month IN (SELECT m FROM wanted)
    GROUP BY 1, 2, 3, 4, 5
),
usage_ AS (  -- tokens for channels whose bill has none (Claude)
    SELECT usage_month AS m, provider, team_env, app_id, model,
           sum(input_tokens + cached_input_tokens + cache_write_tokens + output_tokens) AS usage_tokens
    FROM __SILVER__.usage_line
    WHERE usage_month IN (SELECT m FROM wanted)
    GROUP BY 1, 2, 3, 4, 5
),
k AS (
    SELECT c.*, CASE WHEN c.provider = 'anthropic' THEN coalesce(u.usage_tokens, 0e0) ELSE c.billed_tokens END AS tokens
    FROM cost AS c
    LEFT JOIN usage_ AS u
        ON u.m = c.m AND u.provider = c.provider AND u.team_env IS NOT DISTINCT FROM c.team_env
        AND u.app_id IS NOT DISTINCT FROM c.app_id AND u.model IS NOT DISTINCT FROM c.model
),
cur AS (SELECT * FROM k WHERE m IN (SELECT m FROM months)),
prev AS (  -- last month's rows, shifted onto the month they're compared with
    SELECT CAST(date_add('month', 1, m) AS date) AS m, provider, team_env, app_id, model, team, department,
           sub_department, cost_center, env, app_short_name, model_vendor, model_family, usd, lusd, billed_tokens, tokens
    FROM k WHERE CAST(date_add('month', 1, m) AS date) IN (SELECT m FROM months)
),
j AS (
    SELECT
        coalesce(c.m, p.m) AS usage_month,
        coalesce(c.provider, p.provider) AS channel,
        coalesce(c.team_env, p.team_env) AS team_env,
        coalesce(c.app_id, p.app_id) AS app_id,
        coalesce(c.model, p.model) AS model,
        coalesce(c.team, p.team) AS team, coalesce(c.department, p.department) AS department,
        coalesce(c.sub_department, p.sub_department) AS sub_department, coalesce(c.cost_center, p.cost_center) AS cost_center,
        coalesce(c.env, p.env) AS env, coalesce(c.app_short_name, p.app_short_name) AS app_short_name,
        coalesce(c.model_vendor, p.model_vendor) AS model_vendor, coalesce(c.model_family, p.model_family) AS model_family,
        coalesce(c.usd, 0e0) AS s1, coalesce(c.lusd, 0e0) AS l1, coalesce(c.tokens, 0e0) AS t1,
        coalesce(p.usd, 0e0) AS s0, coalesce(p.lusd, 0e0) AS l0, coalesce(p.tokens, 0e0) AS t0,
        CASE WHEN p.m IS NULL THEN 'new' WHEN c.m IS NULL THEN 'stopped' ELSE 'continuing' END AS status
    FROM cur AS c
    FULL OUTER JOIN prev AS p
        ON p.m = c.m AND p.provider = c.provider AND p.team_env IS NOT DISTINCT FROM c.team_env
        AND p.app_id IS NOT DISTINCT FROM c.app_id AND p.model IS NOT DISTINCT FROM c.model
)
SELECT
    to_hex(md5(to_utf8(concat_ws('|', CAST(usage_month AS varchar), channel, coalesce(team_env, ''), coalesce(app_id, ''),
        coalesce(model, ''))))) AS grain_key,
    usage_month, channel,
    CASE WHEN channel IN ('bedrock', 'azure-openai', 'vertex') THEN 'cloud' ELSE 'direct' END AS channel_type,
    team_env, team, department, sub_department, cost_center, env, app_id, app_short_name, model, model_vendor, model_family,
    status,
    s1 AS spend_usd, l1 AS list_spend_usd, t1 AS tokens, s0 AS prev_spend_usd, l0 AS prev_list_spend_usd, t0 AS prev_tokens,
    CASE WHEN status = 'continuing' AND t0 > 0 AND t1 > 0 THEN (t1 - t0) * (s0 / t0) ELSE 0e0 END AS volume_usd,
    CASE WHEN status = 'continuing' AND t0 > 0 AND t1 > 0 THEN t1 * (s1 / t1 - s0 / t0) ELSE 0e0 END AS price_usd,
    CASE WHEN status = 'new' THEN s1 ELSE 0e0 END AS new_usd,
    CASE WHEN status = 'stopped' THEN -s0 ELSE 0e0 END AS stopped_usd,
    CASE WHEN status = 'continuing' AND NOT (t0 > 0 AND t1 > 0) THEN s1 - s0 ELSE 0e0 END AS other_usd
FROM j
