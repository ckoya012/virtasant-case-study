import type { LogoName } from "@/components/logo"

/*
 * Acronyms. Used bare because both readers know them: AI, API, AWS, CSV, JSON, S3, SQL, USD.
 * Everything else is written out the first time a section uses it: Cost and Usage Report (CUR),
 * FinOps Open Cost and Usage Specification (FOCUS). Terms with a plain name use that name
 * ("exchange rates", "alarm after"), so the reader never meets FX, SLA, WIF or GX.
 */

export type ChannelId = "openai" | "anthropic" | "gemini" | "vertex" | "azure-openai" | "bedrock"

export interface Channel {
  id: ChannelId
  name: string
  logo: LogoName
  /** The cloud this product belongs to, shown as a badge on its logo. */
  cloud?: LogoName
  direct: boolean
}

/** Top to bottom in the order the architecture draws them: direct vendors, then clouds. */
export const CHANNELS: Channel[] = [
  { id: "openai", name: "OpenAI", logo: "logos:openai-icon", direct: true },
  { id: "anthropic", name: "Anthropic", logo: "thesvg:anthropic", direct: true },
  { id: "gemini", name: "Google AI Studio", logo: "thesvg:ai-studio-google", direct: true },
  {
    id: "vertex",
    name: "GCP Vertex AI",
    logo: "thesvg:vertexai-google",
    cloud: "thesvg:google-cloud",
    direct: false,
  },
  {
    id: "azure-openai",
    name: "Azure OpenAI",
    logo: "thesvg:azure-ai-foundry",
    cloud: "thesvg:microsoft-azure",
    direct: false,
  },
  {
    id: "bedrock",
    name: "AWS Bedrock",
    logo: "logos:aws-bedrock",
    cloud: "thesvg:aws",
    direct: false,
  },
]
export const channel = (id: ChannelId) => CHANNELS.find((c) => c.id === id) ?? CHANNELS[0]

/** What one click on a provider says under the architecture (infra/billing/components/collectors.py). */
export const TRACES: Record<ChannelId, string> = {
  openai:
    "collect-openai calls the Costs and Usage APIs every 5 minutes with an admin key from Secrets Manager.",
  anthropic:
    "collect-anthropic calls the Cost and Usage APIs every 5 minutes with an admin key from Secrets Manager.",
  gemini:
    "Google exports billing to BigQuery. collect-gcp reads it every 5 minutes, signed in by its AWS role, with no Google key stored.",
  vertex:
    "Vertex AI shares Google's billing export with AI Studio. Request labels tell the two apart by app.",
  "azure-openai":
    "Azure writes a daily cost file. Event Grid calls load-azure-focus as soon as it lands.",
  bedrock:
    "AWS writes the Cost and Usage Report straight to Landing. The new file starts load-aws-cur, which fills Bronze.",
}

/** What one click on a Lambda function shows. From handler.py and each collector in infra/billing/collectors, and
 *  the schedules and retries in infra/billing/components/collectors.py. `writes` opens a table in Data lineage. */
export type FunctionId =
  | "collect-openai"
  | "collect-anthropic"
  | "collect-gcp"
  | "load-azure-focus"
  | "collect-fx"
  | "load-aws-cur"
  | "refresh-medallion"
const RETRY = "Lambda tries twice more. After that, the next run reads the same 7 days again."
const QUEUE =
  "Lambda tries twice more. Then the load waits 14 days in the dead-letter queue, and the hourly check tries again."
export const FUNCTIONS: Record<
  FunctionId,
  { starts: string; does: string; writes: string[]; also?: string; fails: string; code: string }
> = {
  "collect-openai": {
    starts: "Every 5 minutes",
    does: "Reads the last 7 days of costs and usage. If anything changed, it saves the original to Landing and updates the changed rows in Bronze.",
    writes: ["openai_costs", "openai_usage"],
    fails: RETRY,
    code: "openai.py",
  },
  "collect-anthropic": {
    starts: "Every 5 minutes",
    does: "Reads the last 7 days of cost and usage, both by the hour, and updates what changed. Bronze keeps the costs in cents.",
    writes: ["anthropic_cost", "anthropic_usage"],
    fails: RETRY,
    code: "anthropic.py",
  },
  "collect-gcp": {
    starts: "Every 5 minutes",
    does: "Reads the billing rows Google added since the last run, for both AI Studio and Vertex AI. It never deletes a row.",
    writes: ["gcp_billing"],
    fails: "Its bookmark only moves after a good run, so the next run reads the same rows again.",
    code: "gcp_billing.py",
  },
  "load-azure-focus": {
    starts: "When Azure's daily file is ready, plus an hourly check",
    does: "Checks that the call came from Azure, copies the file to Landing, then replaces that month in Bronze.",
    writes: ["azure_costs"],
    fails: QUEUE,
    code: "azure_focus.py",
  },
  "collect-fx": {
    starts: "Every hour",
    does: "Reads 430 days of Bank of Canada rates and updates any that changed.",
    writes: ["fx_rates"],
    fails: "The last published rate carries over until a new one arrives.",
    code: "fx.py",
  },
  "load-aws-cur": {
    starts: "When AWS finishes writing its report, plus an hourly check",
    does: "Reads the whole month's report and replaces that month in Bronze.",
    writes: ["aws_cur"],
    fails: QUEUE,
    code: "aws_cur.py",
  },
  "refresh-medallion": {
    starts: "Every 5 minutes",
    does: "Finds the months that changed and rebuilds them in Silver, then Gold. Then it runs the 29 checks and freezes any month that is due.",
    writes: [],
    also: "Every Silver and Gold table",
    fails:
      "One provider failing does not stop the others. If a Gold table fails, the next run rebuilds every month.",
    code: "medallion.py",
  },
}

/** What one click on a layer shows: the job it does, and the table to open in Data lineage. */
export type LayerId = "bronze" | "silver" | "gold"
export const LAYERS: Record<LayerId, { title: string; table: string; rows: [string, string][] }> = {
  bronze: {
    title: "Kept as sent",
    table: "azure_costs",
    rows: [
      ["Currency", "Cents, US$ and C$"],
      ["Quantity", "Tokens, units, millions"],
      ["Names", "Each provider's own"],
      ["Source", "The file it came from"],
    ],
  },
  silver: {
    title: "What gets fixed",
    table: "cost_line",
    rows: [
      ["Cents, Canadian dollars", "→ US dollars"],
      ["Units, millions of tokens", "→ Tokens"],
      ["gpt 4.1 mini Inp glbl Tokens", "→ gpt-4.1-mini, input"],
      ["app3102", "→ sketch-gen, Trend Studio"],
    ],
  },
  gold: {
    title: "Questions it answers",
    table: "spend_daily",
    rows: [
      ["What are we spending?", "spend_daily"],
      ["Is usage driving it up?", "spend_monthly"],
      ["Which channel has the best price?", "model_unit_cost_daily"],
      ["Where is the waste?", "spend_daily"],
    ],
  },
}

/* --- Sources (sources.py, sql/silver/*.sql) --- */
export type Has = "yes" | "no"
export interface SourceRow {
  id: ChannelId
  bill: string
  tokens: string
  tokenCost: Has
  requests: Has
  detail: "Hour" | "Day"
  names: string
  /** How long after the call the cost shows up, as the provider's own documentation states it (read 30 Dec 2026). */
  age: string
  /** The page that says so. */
  ageDoc: string
  alarmHours: number
}
export const SOURCES: SourceRow[] = [
  {
    id: "openai",
    bill: "Costs API",
    tokens: "Cost report and usage API",
    tokenCost: "yes",
    requests: "yes",
    detail: "Day",
    names: "API key",
    age: "No figure given",
    ageDoc: "https://help.openai.com/en/articles/10478918-reviewing-api-usage-and-costs",
    alarmHours: 26,
  },
  {
    id: "anthropic",
    bill: "Cost API",
    tokens: "Usage API",
    tokenCost: "yes",
    requests: "yes",
    detail: "Hour",
    names: "API key",
    age: "4 hours, at most 24",
    ageDoc:
      "https://platform.claude.com/docs/en/manage-claude/usage-cost-analytics-api#data-freshness",
    alarmHours: 26,
  },
  {
    id: "gemini",
    bill: "Billing export",
    tokens: "Cost report",
    tokenCost: "yes",
    requests: "no",
    detail: "Hour",
    names: "Project per app",
    age: "A day, sometimes more",
    ageDoc:
      "https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery-tables/detailed-usage",
    alarmHours: 48,
  },
  {
    id: "vertex",
    bill: "Billing export",
    tokens: "Cost report",
    tokenCost: "yes",
    requests: "no",
    detail: "Hour",
    names: "Request label",
    age: "A day, sometimes more",
    ageDoc:
      "https://docs.cloud.google.com/billing/docs/how-to/export-data-bigquery-tables/detailed-usage",
    alarmHours: 48,
  },
  {
    id: "azure-openai",
    bill: "FinOps Open Cost and Usage Specification (FOCUS) export",
    tokens: "Cost report",
    tokenCost: "yes",
    requests: "no",
    detail: "Day",
    names: "Resource tag",
    age: "8 to 24 hours",
    ageDoc:
      "https://learn.microsoft.com/en-us/azure/cost-management-billing/costs/understand-cost-mgt-data",
    alarmHours: 50,
  },
  {
    id: "bedrock",
    bill: "Cost and Usage Report (CUR) 2.0",
    tokens: "Cost report",
    tokenCost: "yes",
    requests: "no",
    detail: "Hour",
    names: "Profile and tag",
    age: "Updated 1 to 3 times a day",
    ageDoc: "https://docs.aws.amazon.com/cur/latest/userguide/dataexports-create-standard.html",
    alarmHours: 48,
  },
]

/** One model as two bills write it, and its one name in dim_model. */
export const SPELLINGS: { model: string; bills: [ChannelId, string][] }[] = [
  {
    model: "claude-haiku-4.5",
    bills: [
      ["anthropic", "claude-haiku-4-5-20251001"],
      ["bedrock", "Claude Haiku 4.5 (Amazon Bedrock Edition)"],
    ],
  },
  {
    model: "gpt-4.1-mini",
    bills: [
      ["openai", "gpt-4.1-mini-2025-04-14"],
      ["azure-openai", "gpt 4.1 mini Inp glbl Tokens"],
    ],
  },
  {
    model: "gemini-3.8-flash",
    bills: [
      ["gemini", "Generate content input token count gemini 3.8 flash text"],
      ["vertex", "Gemini 3.8 Flash Global Text Input - Predictions"],
    ],
  },
]

/* --- Data model (information_schema of the live lake, medallion.py) --- */
export type Tier = "dim" | "fact" | "gold"
export interface Table {
  id: string
  tier: Tier
  row: string
  key: string
}
export const TABLES: Table[] = [
  { id: "dim_team_env", tier: "dim", row: "a team, by date", key: "team_env + valid_from" },
  { id: "dim_app", tier: "dim", row: "an app and its owner, by date", key: "app_id + valid_from" },
  {
    id: "dim_scope",
    tier: "dim",
    row: "a cloud account or resource, by date",
    key: "platform + scope_id + valid_from",
  },
  { id: "dim_key", tier: "dim", row: "an API key", key: "provider + key_id" },
  { id: "dim_model", tier: "dim", row: "one spelling of a model", key: "alias" },
  { id: "fx_daily", tier: "dim", row: "a currency's rate for a day", key: "currency + rate_date" },
  { id: "cost_line", tier: "fact", row: "one line on a cost report", key: "line_id" },
  { id: "usage_line", tier: "fact", row: "one line from a usage API", key: "line_id" },
  {
    id: "spend_daily",
    tier: "gold",
    row: "a day of spend for one app, model and token type",
    key: "grain_key",
  },
  {
    id: "usage_daily",
    tier: "gold",
    row: "a day of tokens and requests for one app",
    key: "grain_key",
  },
  { id: "spend_monthly", tier: "gold", row: "why spend changed from last month", key: "grain_key" },
  {
    id: "model_unit_cost_daily",
    tier: "gold",
    row: "a model's price on one channel",
    key: "grain_key",
  },
  { id: "budget_monthly", tier: "gold", row: "a team's budget and spend", key: "grain_key" },
  {
    id: "reconciliation_daily",
    tier: "gold",
    row: "usage report against the cost report",
    key: "grain_key",
  },
]
const DIMS = ["dim_team_env", "dim_app", "dim_scope", "dim_key", "dim_model"]
export const EDGES: [string, string][] = [
  ...[...DIMS, "fx_daily"].map((d): [string, string] => [d, "cost_line"]),
  ...DIMS.map((d): [string, string] => [d, "usage_line"]),
  ...[
    "spend_daily",
    "spend_monthly",
    "model_unit_cost_daily",
    "budget_monthly",
    "reconciliation_daily",
  ].map((g): [string, string] => ["cost_line", g]),
  ...["usage_daily", "spend_monthly", "model_unit_cost_daily", "reconciliation_daily"].map(
    (g): [string, string] => ["usage_line", g],
  ),
]

/* --- Attribution --- */
export const CONTAINERS: Record<ChannelId, { team: string; app: string }> = {
  openai: { team: "Project", app: "Service account" },
  anthropic: { team: "Workspace", app: "Service account" },
  gemini: { team: "Folder", app: "Project" },
  vertex: { team: "Project", app: "Label" },
  "azure-openai": { team: "Subscription", app: "Foundry resource" },
  bedrock: { team: "Account", app: "Inference profile" },
}

/* --- Trust: the 29 Great Expectations checks (quality.py), grouped by what they prove --- */
export const CHECKS: { n: number; name: string }[] = [
  { n: 8, name: "Nothing lost between layers" },
  { n: 2, name: "No line counted twice" },
  { n: 1, name: "Every line in US dollars" },
  { n: 15, name: "Only known teams, apps and models" },
  { n: 1, name: "Reasons add up to the change" },
  { n: 1, name: "At least 90% tied to an app" },
  { n: 1, name: "Usage and cost reports agree" },
]
