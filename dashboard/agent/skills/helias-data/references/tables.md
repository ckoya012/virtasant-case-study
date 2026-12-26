# Tables

The snapshot holds the lake's gold tables (aggregates the dashboard reads) and silver tables (one row per billed or usage line, and the reference data). Names match the lake: `gold.spend_daily` here is `"s3tablescatalog/helias-billing".gold.spend_daily` in Athena. Dates are UTC calendar days. Money is US dollars, billed, after discounts, unless a column says list.

## gold.spend_daily

Billed spend per day: the central fact. Use it for almost every spend question.
Grain: usage_date × channel × team_env × app × model × token_type × attribution.

- `usage_date`: the UTC day the usage happened.
- `usage_month`: first day of the usage month (DATE). Filter months with `usage_month = DATE '2026-11-01'`.
- `channel`: where the money went: openai, anthropic (direct vendors), bedrock, azure-openai, vertex, gemini (AI Studio).
- `platform`: the bill it came from: openai, anthropic, aws, azure, gcp.
- `channel_type`: direct (bought from the model vendor) or cloud (bought through AWS, Azure or GCP).
- `team_env`: the team's environment container, e.g. storefront--prod. The unit budgets are set on.
- `team`: the owning team as of the usage day.
- `department`, `sub_department`: the org above the team, as of the usage day.
- `cost_center`: finance's cost center (cc- and four digits), as of the usage day.
- `env`: prod or non-prod.
- `current_team_env`, `current_department`, `current_cost_center`: the same line under today's org (after reorgs and app moves). Use these only when asked about the org as it is now.
- `app_id`: the registry id of the app (app2101). Empty when the line is known only to a team.
- `app_short_name`: the app's short name (search, care-bot, llm-gateway). What people call the app.
- `model`: canonical model name (gpt-5.5, claude-sonnet-5.6, gemini-3.8-flash), the same whichever channel sold it.
- `model_vendor`: who made the model: openai, anthropic, google, amazon.
- `model_family`: models priced and compared together (gpt-5.5, claude-sonnet, gemini-flash, nova).
- `token_type`: input, cached_input, cache_write, output, mixed (a bill line that doesn't split), other.
- `attribution`: how the line was tied to an owner, the first rule that matched: api-key, resource-tag, request-label, resource-id, app-project, principal-tag, team-scope (only the team is known), unattributed.
- `key_retired`: true when spend came through an API key the registry has retired.
- `cost_usd`: billed USD, the number of record. Always sum this for "spend" or "cost".
- `list_cost_usd`: the same usage at public list price.
- `discount_usd`: list minus billed (credits, free tiers, complimentary tokens).
- `cost_unconverted`: billed amount in the bill's own currency, before FX.
- `tokens`: tokens on the bill. Anthropic's cost report has no tokens: use gold.usage_daily for Claude tokens.
- `line_count`: how many silver lines were summed.

## gold.usage_daily

Tokens and requests per day from the vendors' usage APIs (OpenAI and Anthropic direct only; cloud channels report no requests).
Grain: usage_date × channel × team_env × app × model × attribution.

- `input_tokens`: uncached input tokens.
- `cached_input_tokens`: input served from the prompt cache (cheaper).
- `cache_write_tokens`: tokens written to the prompt cache.
- `output_tokens`: generated tokens.
- `total_tokens`: all four added.
- `requests`: API requests.
- Other columns as in gold.spend_daily.

## gold.model_unit_cost_daily

The price paid for the same work: billed and list USD per 1M tokens per day, channel and model.
Grain: usage_date × channel × model.

- `usd_per_mtok`: billed USD per million tokens (all token types blended).
- `list_usd_per_mtok`: list USD per million tokens.
- `input_usd_per_mtok`, `output_usd_per_mtok`: billed USD per million input or output tokens.
- `usd_per_request`: billed USD per request where requests are known.
- `billed_tokens`, `usage_tokens`, `tokens`: tokens from the bill, from the usage API, and the one used for the price.
- `cost_usd`, `list_cost_usd`, `requests`: the day's totals behind the prices.

## gold.spend_monthly

Month-over-month change per row, split exactly into drivers. The rows add up: prev_spend_usd + volume_usd + price_usd + new_usd + stopped_usd + other_usd = spend_usd.
Grain: usage_month × channel × team_env × app × model.

- `status`: continuing, new (no spend the month before), stopped (no spend this month).
- `spend_usd`, `prev_spend_usd`: this month's and the previous month's billed USD.
- `tokens`, `prev_tokens`: tokens this month and the month before.
- `volume_usd`: change from using more or fewer tokens at last month's price.
- `price_usd`: change from paying a different price per token.
- `new_usd`: spend on rows that had none the month before.
- `stopped_usd`: spend that went away (negative).
- `other_usd`: the remainder where tokens aren't known.

## gold.budget_monthly

Each team env's month against its budget, with a run-rate forecast for the current month.
Grain: usage_month × team_env.

- `budget_usd`: finance's monthly budget for the team env, as of the month's last day (or today).
- `spend_usd`: billed USD so far in the month.
- `forecast_usd`: spend ÷ days elapsed × days in month (the current month); the actual for past months.
- `spend_pct_of_budget`: spend ÷ budget.
- `days_in_month`, `days_elapsed`: for the forecast.

## gold.reconciliation_daily

The vendors' usage APIs against their billing APIs per day and model: whether the two sources agree.
Grain: usage_date × channel × team_env × model × metric.

- `metric`: what is compared (tokens).
- `usage_api_value`, `billing_value`: the two sources' numbers.
- `delta`, `delta_pct`: billing minus usage, and as a share.
- `status`: match (within 2%), mismatch, billing_only, usage_only, provisional (today, still arriving).
- `cost_usd`: the billed USD at stake.

## gold.dq_results

Data-quality checks (Great Expectations) per pipeline run.
Grain: run_id × check_name × scope.

- `run_id`, `run_at`: the run. The latest run is `run_id = (SELECT max_by(run_id, run_at) FROM gold.dq_results)`.
- `check_name`: e.g. silver_gold_conservation, unmapped_models, attribution_coverage, reconciliation, fx_coverage.
- `status`: pass, warn or fail.
- `observed`, `expected`, `detail`: what was measured and the expectation's message.

## gold.pipeline_health

Freshness per source against its SLA.
Grain: source × kind.

- `kind`: data (bronze freshness) or collector (heartbeat).
- `last_commit_at`, `age_hours`, `sla_hours`, `status` (ok or stale), `checked_at`.

## gold.month_close

Spend frozen when a month closed, so later changes show up as restatements.
Grain: usage_month × team_env × cost_center × channel.

- `closed_at`, `spend_usd`, `list_spend_usd`, `line_count`.

## gold.restatements

Changes to a closed month detected after it closed (a provider credit or a late line).
Grain: detected_at × usage_month × team_env × cost_center × channel.

- `closed_usd`, `current_usd`, `delta_usd`, `delta_pct`.

## silver.cost_line

One billed line, as the provider sent it, conformed: the evidence behind every gold number. Use it to cite a specific line, its bill, key or resource, or the raw model name.
Grain: line_id.

- `usage_date`, `usage_month`, `invoice_month`: when it was used and which invoice it lands on.
- `provider`: the channel (openai, anthropic, bedrock, azure-openai, vertex, gemini).
- `scope_id`: the provider container (project, workspace, account, subscription).
- `key_id`, `key_name`, `resource_id`: the API key or cloud resource the line came through.
- `model_raw`: the model string on the bill; `model` its canonical name; `model_mapped` false when the catalog didn't know it.
- `charge_type`, `token_type_raw`, `token_type`: the bill's charge and token type.
- `usage_quantity`, `usage_unit`, `tokens`: quantity as billed.
- `cost`, `list_cost`, `currency`: amount in the bill's currency; `units_per_usd`, `fx_rate_date`: the FX rate used.
- `cost_usd`, `list_cost_usd`: in USD.
- `bronze_table`, `bronze_source`: the raw table and file the line came from. `bronze_source` starting with backfill/ marks backfilled mock history.
- Org columns as in gold.spend_daily (as of the usage day).

## silver.usage_line

One usage-API line (OpenAI and Anthropic direct), the evidence behind gold.usage_daily.
Grain: line_id.

- Token and request columns as in gold.usage_daily; lineage columns as in silver.cost_line.

## silver.dim_team_env

The org over time: one row per team env per period its definition held.
Grain: team_env × valid_from.

- `team_name`, `department_name`, `sub_department_name`: display names.
- `monthly_budget_usd`: finance's monthly budget in force from valid_from to valid_to.
- `valid_from`, `valid_to`: the period (valid_to empty = still in force).

## silver.dim_app

Apps over time: which team owned each app when.
Grain: app_id × valid_from.

- `short_name`, `app_name`, `team`, `cost_center`, `valid_from`, `valid_to`.

## silver.dim_model

The model catalog: every alias a bill uses, mapped to one canonical model.
Grain: alias.

- `alias`, `model`, `vendor`, `family`.

## silver.fx_daily

Bank of Canada exchange rates used to convert bills to USD.
Grain: currency × rate_date.

- `units_per_usd`: units of the currency per US dollar; `published_date`, `carried_forward` (weekend or holiday: the last business day's rate).
