# Glossary

## Billed spend is the number of record

"Spend", "cost" and "how much" mean billed USD after discounts: sum `cost_usd`. List price (`list_cost_usd`) is context only, for "what would it cost at list" or discount questions. Never add billed and list together.

## Channels and channel types

Helias buys AI six ways. Direct from the vendor: OpenAI (`openai`) and Anthropic's Claude API (`anthropic`). Through a cloud: AWS Bedrock (`bedrock`), Azure OpenAI / Foundry (`azure-openai`), Google Vertex AI (`vertex`) and Google AI Studio's Gemini API (`gemini`). `channel_type` is direct or cloud. The same model can be bought through several channels at different prices (see gold.model_unit_cost_daily).

## The org: department, team, team env, app, cost center

Departments contain sub-departments, which contain teams. Each team has one container per env (its team env, e.g. storefront--prod): the AWS account, Azure subscription, GCP project or Claude workspace its spend lands in, and the unit budgets are set on. Teams own apps (search, care-bot, llm-gateway); an app has an id (app2101) and a short name. Every team has a finance cost center (cc-2100). People say "the storefront team", "Search", "the care bot", "customer care": resolve these with `helias search` before filtering.

## As of the usage day vs current org

Gold keeps each line's owner as it was on the day it was used (team, department, cost_center) and as it is today (current_team_env, current_department, current_cost_center). Default to as-of. Use current_* only when the question is about today's org ("under the current structure", "after the reorg").

## Attribution: how a line gets an owner

Each billed line is tied to an app by the first rule that matches: the API key (api-key), the cloud resource's app-id tag (resource-tag), a request label (request-label, Vertex), the app's own resource (resource-id), the app's own project (app-project, AI Studio), the caller's IAM principal tag (principal-tag). Lines tied only to a team env are team-scope; lines with no owner are unattributed. "Attributed to an app" excludes team-scope and unattributed.

## Budgets

Finance sets a monthly budget per team env (`gold.budget_monthly.budget_usd`, from the registry's finance_budget_usd; dated history in silver.dim_team_env). The current month's forecast is a run rate: spend so far ÷ days elapsed × days in the month. "Over budget" means forecast_usd > budget_usd for the current month, spend_usd > budget_usd for a closed month. Budgets were set in January 2025, re-forecast from July 2025, and reset from January 2026.

## Tokens

Token types: input (uncached), cached_input (served from the prompt cache, cheaper), cache_write, output. Bills for OpenAI, Bedrock, Azure and Gemini carry tokens (gold.spend_daily.tokens); Anthropic's cost report doesn't, so Claude tokens come from the usage API (gold.usage_daily). For total tokens across channels, take spend_daily tokens for every channel except anthropic, plus usage_daily total_tokens for anthropic. Cache hit rate = cached_input_tokens ÷ (input_tokens + cached_input_tokens).

## Unit price

Price for the same work is USD per million tokens: cost_usd ÷ tokens × 1e6, per model and channel (gold.model_unit_cost_daily). A blended rate across models mixes cheap and expensive models: compare like with like (one model, or one family) before calling a price change.

## Spend drivers

Month-over-month change splits exactly into volume (more or fewer tokens at last month's price), price (a different price per token), new (spend on rows with none the month before), stopped (spend that went away) and other (no token data). From gold.spend_monthly; the parts add up to the change. Mix is the part of volume that comes from shifting between cheaper and dearer models.

## Reconciliation

The usage API and the billing API should agree on tokens per day and model. A mismatch is a settled day where they differ by more than 2%; today's rows are provisional. Seeded examples: two days where OpenAI's billing ran 7% above its usage API.

## Mock history and real data

History before each provider's first real day is backfilled mock data: provider-shaped lines generated from the real ones and run through the real pipeline, from 2025-01-01. In silver it is marked by bronze_source starting with backfill/. The mock history ends on Dec 17, 2026 for OpenAI, Gemini and Vertex, and Dec 23, 2026 for Anthropic, Bedrock and Azure; real data follows (the hourly test traffic, so real days are small). `helias tables` shows the snapshot's mock_history_through. Say so when an answer depends on the boundary (for example "last 7 days" is mostly real test traffic).

## Model generations

No line is billed to a model before it shipped. Apps moved to each new model a few weeks after launch: gpt-4o → gpt-4.1 → gpt-5 → gpt-5.2 → gpt-5.4 → gpt-5.5; claude-3.5-sonnet → … → claude-sonnet-5.6; gemini-1.5-flash → … → gemini-3.8-flash; Claude 3.5 Haiku → Haiku 4.5 on Bedrock. A spend change in the month a new model arrived is often a price effect.

## Seasonality

A fashion retailer: Black Friday and Cyber week (the busiest days of the year for customer-facing apps), the January returns wave (returns-ai, care-bot), fashion weeks in February and September (trend-radar, sketch-gen), month and quarter close (invoice-ai), quarterly planning (demand-ai), the February budget freeze, the August lull. Weekends run about half of a weekday.

## Data quality and freshness

gold.dq_results holds the Great Expectations checks of every pipeline run (pass, warn, fail); gold.pipeline_health how old each source's newest data is against its SLA. Mention a failing check or a stale source when it affects an answer.
