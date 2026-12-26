import type { LogoName } from "@/components/logo";

/*
 * Acronyms. Used bare because both readers know them: AI, API, AWS, CSV, JSON, S3, SQL, USD.
 * Everything else is written out the first time a section uses it: Cost and Usage Report (CUR),
 * FinOps Open Cost and Usage Specification (FOCUS). Terms with a plain name use that name
 * ("exchange rates", "alarm after"), so the reader never meets FX, SLA, WIF or GX.
 */

export type ChannelId = "openai" | "anthropic" | "gemini" | "vertex" | "azure-openai" | "bedrock";

export interface Channel {
  id: ChannelId;
  name: string;
  logo: LogoName;
  direct: boolean;
}

/** Top to bottom in the order the architecture draws them: direct vendors, then clouds. */
export const CHANNELS: Channel[] = [
  { id: "openai", name: "OpenAI", logo: "logos:openai-icon", direct: true },
  { id: "anthropic", name: "Claude", logo: "logos:claude-icon", direct: true },
  { id: "gemini", name: "Google AI Studio", logo: "logos:google-gemini-icon", direct: true },
  { id: "vertex", name: "GCP Vertex AI", logo: "logos:google-cloud", direct: false },
  { id: "azure-openai", name: "Azure Foundry", logo: "logos:azure-icon", direct: false },
  { id: "bedrock", name: "AWS Bedrock", logo: "logos:aws-bedrock", direct: false },
];
export const channel = (id: ChannelId) => CHANNELS.find((c) => c.id === id) ?? CHANNELS[0];

/** What one click on a provider says under the architecture (infra/billing/components/collectors.py). */
export const TRACES: Record<ChannelId, string> = {
  openai: "collect-openai calls the Costs and Usage APIs every 5 minutes with an admin key from Secrets Manager.",
  anthropic: "collect-anthropic calls the Cost and Usage APIs every 5 minutes with an admin key from Secrets Manager.",
  gemini: "Google exports billing to BigQuery. collect-gcp reads it every 5 minutes, signed in by its AWS role, with no Google key stored.",
  vertex: "Vertex AI shares Google's billing export with AI Studio. Request labels tell the two apart by app.",
  "azure-openai": "Azure writes a daily cost file. Event Grid calls load-azure-focus as soon as it lands.",
  bedrock: "AWS writes the Cost and Usage Report straight to Landing. The new file starts load-aws-cur, which fills Bronze.",
};

/* --- Sources (sources.py, sql/silver/*.sql) --- */
export type Has = "yes" | "no";
export interface SourceRow {
  id: ChannelId;
  bill: string;
  usage: string | null;
  tokenCost: Has;
  requests: Has;
  detail: "Hour" | "Day";
  names: string;
  every: string;
  alarmHours: number;
  live: boolean;
}
export const SOURCES: SourceRow[] = [
  { id: "openai", bill: "Costs API", usage: "Usage API", tokenCost: "yes", requests: "yes", detail: "Day", names: "API key", every: "Every 5 minutes", alarmHours: 26, live: true },
  { id: "anthropic", bill: "Cost API", usage: "Usage API", tokenCost: "no", requests: "yes", detail: "Hour", names: "API key", every: "Every 5 minutes", alarmHours: 26, live: true },
  { id: "gemini", bill: "Billing export", usage: null, tokenCost: "yes", requests: "no", detail: "Hour", names: "Project per app", every: "Every 5 minutes", alarmHours: 48, live: false },
  { id: "vertex", bill: "Billing export", usage: null, tokenCost: "yes", requests: "no", detail: "Hour", names: "Request label", every: "Every 5 minutes", alarmHours: 48, live: false },
  { id: "azure-openai", bill: "FinOps Open Cost and Usage Specification (FOCUS) export", usage: null, tokenCost: "yes", requests: "no", detail: "Day", names: "Resource tag", every: "Daily file", alarmHours: 50, live: true },
  { id: "bedrock", bill: "Cost and Usage Report (CUR) 2.0", usage: null, tokenCost: "yes", requests: "no", detail: "Hour", names: "Profile and tag", every: "Up to 3 files a day", alarmHours: 48, live: true },
];

/* --- Data model (information_schema of the live lake, medallion.py) --- */
export type Tier = "dim" | "fact" | "gold";
export interface Table {
  id: string;
  tier: Tier;
  row: string;
  key: string;
}
export const TABLES: Table[] = [
  { id: "dim_team_env", tier: "dim", row: "a team, by date", key: "team_env + valid_from" },
  { id: "dim_app", tier: "dim", row: "an app and its owner, by date", key: "app_id + valid_from" },
  { id: "dim_scope", tier: "dim", row: "a cloud account or resource, by date", key: "platform + scope_id + valid_from" },
  { id: "dim_key", tier: "dim", row: "an API key", key: "provider + key_id" },
  { id: "dim_model", tier: "dim", row: "one spelling of a model", key: "alias" },
  { id: "fx_daily", tier: "dim", row: "a currency's rate for a day", key: "currency + rate_date" },
  { id: "cost_line", tier: "fact", row: "one line on a bill", key: "line_id" },
  { id: "usage_line", tier: "fact", row: "one line from a usage API", key: "line_id" },
  { id: "spend_daily", tier: "gold", row: "a day of spend for one app, model and token type", key: "grain_key" },
  { id: "usage_daily", tier: "gold", row: "a day of tokens and requests for one app", key: "grain_key" },
  { id: "spend_monthly", tier: "gold", row: "a month's change, split by cause", key: "grain_key" },
  { id: "model_unit_cost_daily", tier: "gold", row: "a model's price on one channel", key: "grain_key" },
  { id: "budget_monthly", tier: "gold", row: "a team's budget and spend", key: "grain_key" },
  { id: "reconciliation_daily", tier: "gold", row: "usage API against the bill", key: "grain_key" },
];
const DIMS = ["dim_team_env", "dim_app", "dim_scope", "dim_key", "dim_model"];
export const EDGES: [string, string][] = [
  ...[...DIMS, "fx_daily"].map((d): [string, string] => [d, "cost_line"]),
  ...DIMS.map((d): [string, string] => [d, "usage_line"]),
  ...["spend_daily", "spend_monthly", "model_unit_cost_daily", "budget_monthly", "reconciliation_daily"].map((g): [string, string] => ["cost_line", g]),
  ...["usage_daily", "spend_monthly", "model_unit_cost_daily", "reconciliation_daily"].map((g): [string, string] => ["usage_line", g]),
];

/* --- Attribution --- */
export const CONTAINERS: Record<ChannelId, { team: string; app: string }> = {
  openai: { team: "Project", app: "Service account" },
  anthropic: { team: "Workspace", app: "Service account" },
  gemini: { team: "Folder", app: "Project" },
  vertex: { team: "Project", app: "Label" },
  "azure-openai": { team: "Subscription", app: "Foundry resource" },
  bedrock: { team: "Account", app: "Inference profile" },
};

/* --- Trust: the 29 Great Expectations checks (quality.py), grouped by what they prove --- */
export const CHECKS: { n: number; name: string }[] = [
  { n: 8, name: "Nothing lost between layers" },
  { n: 2, name: "No line counted twice" },
  { n: 1, name: "Every line in US dollars" },
  { n: 15, name: "Only known teams, apps and models" },
  { n: 1, name: "Reasons add up to the change" },
  { n: 1, name: "At least 90% tied to an app" },
  { n: 1, name: "Usage agrees with the bill" },
];

/* --- Decisions. --- */
export const DECISIONS: { pick: string; pass: string; why: string; pickLogo?: LogoName; passLogo?: LogoName }[] = [
  { pick: "EventBridge and Lambda", pass: "Airflow, on Amazon Managed Workflows (MWAA) or Astronomer", why: "Keeps everything AWS-native. Airflow is also a strong option as steps grow.", pickLogo: "logos:aws-eventbridge", passLogo: "logos:airflow-icon" },
  { pick: "Iceberg on S3 Tables", pass: "A data warehouse", why: "Open format, no idle cost. Athena reads it with SQL.", pickLogo: "logos:aws-s3" },
  { pick: "Each provider's own bill", pass: "A cost tool or gateway", why: "Sees every call, even from teams that skip the gateway." },
  { pick: "What was billed", pass: "Usage × list price", why: "Includes discounts and credits." },
  { pick: "One row per day", pass: "Per hour or request", why: "Two of the six bills stop at the day." },
  { pick: "A container per team", pass: "Tags alone", why: "OpenAI and Claude bills carry no tags." },
  { pick: "Pulumi in Python", pass: "Console clicks", why: "One registry names everything.", pickLogo: "logos:pulumi-icon" },
];
