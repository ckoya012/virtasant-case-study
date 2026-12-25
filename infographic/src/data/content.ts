import type { LogoName } from "@/components/logo";
import live from "./live.json";

export type ChannelId = "openai" | "anthropic" | "gemini" | "bedrock" | "azure-openai" | "vertex";

export const CHANNELS: { id: ChannelId; name: string; logo: LogoName; via: "direct" | "cloud" }[] = [
  { id: "openai", name: "OpenAI", logo: "logos:openai-icon", via: "direct" },
  { id: "anthropic", name: "Claude", logo: "logos:claude-icon", via: "direct" },
  { id: "gemini", name: "AI Studio", logo: "logos:google-gemini-icon", via: "direct" },
  { id: "bedrock", name: "Bedrock", logo: "logos:aws-bedrock", via: "cloud" },
  { id: "azure-openai", name: "Azure OpenAI", logo: "logos:azure-icon", via: "cloud" },
  { id: "vertex", name: "Vertex AI", logo: "logos:google-cloud", via: "cloud" },
];
export const channel = (id: string) => CHANNELS.find((c) => c.id === id) ?? CHANNELS[0];

export const SOURCES: Record<
  ChannelId,
  { spend: string; spendLogo: LogoName; usage: boolean; sla: number; team: string; app: string; gap: string }
> = {
  openai: { spend: "Costs API", spendLogo: "logos:openai-icon", usage: true, sla: 26, team: "project", app: "API key", gap: "No tags. Costs are daily." },
  anthropic: { spend: "Cost report", spendLogo: "logos:anthropic-icon", usage: true, sla: 26, team: "workspace", app: "API key", gap: "Amounts in cents. No token split in cost." },
  gemini: { spend: "Billing export", spendLogo: "si:googlebigquery", usage: false, sla: 48, team: "folder", app: "app project", gap: "No key split. Free tier hides cost." },
  bedrock: { spend: "Cost and Usage Report (CUR) 2.0", spendLogo: "logos:aws-s3", usage: false, sla: 48, team: "account", app: "profile tag", gap: "Tags only after activation, not retroactive." },
  "azure-openai": { spend: "FinOps Open Cost and Usage Specification (FOCUS) export", spendLogo: "logos:microsoft-azure", usage: false, sla: 50, team: "subscription", app: "Foundry resource", gap: "Keys can't be named (key1/key2)." },
  vertex: { spend: "Billing export", spendLogo: "si:googlebigquery", usage: false, sla: 48, team: "project", app: "request labels", gap: "Unlabelled calls stop at the team." },
};

export type Team = (typeof live.departments)[number]["subs"][number]["teams"][number];
export type App = Team["apps"][number];
const ORDER = ["ecommerce", "design", "supply-chain", "stores", "marketing", "corporate", "technology"]; // registry order
export const DEPARTMENTS = [...live.departments].sort((a, b) => ORDER.indexOf(a.slug) - ORDER.indexOf(b.slug));
export const TEAMS = DEPARTMENTS.flatMap((d) => d.subs.flatMap((s) => s.teams.map((t) => ({ ...t, dept: d, sub: s }))));
export const APPS = TEAMS.flatMap((t) => t.apps.map((a) => ({ ...a, team: t })));
export const CHECKED_AT = live.checkedAt;
export const DEFERRED_AZURE = live.deferred["azure-openai"];

/** Apps the registry assigns to Azure whose team env waits for an Azure subscription. */
export const AZURE_WAITING: Record<string, string> = { app2101: "storefront--prod", app5101: "store-ops--prod" };

export const DECISIONS: { chose: string; over: string; why: string; icon: string }[] = [
  { icon: "receipt", chose: "Billing is the number of record", over: "usage × list price", why: "Only billed cost carries discounts, credits and Marketplace pricing." },
  { icon: "plug", chose: "Native exports and admin APIs", over: "a FinOps tool or gateway-only metering", why: "They see every call, including teams that skip the gateway." },
  { icon: "database", chose: "Amazon Simple Storage Service (S3) Tables, Iceberg + Athena", over: "a warehouse", why: "Small data, bursty reads, next to the Cost and Usage Report (CUR); open format, no idle cost." },
  { icon: "layers", chose: "Medallion with contracts", over: "one big transform", why: "Bronze never interprets; every rule lives once in silver." },
  { icon: "grid", chose: "Daily grain", over: "hourly or per request", why: "Finest grain every bill shares; no bill prices a request." },
  { icon: "split", chose: "Two facts: cost and usage", over: "one wide table", why: "Different sources and grains; joining rows invents precision." },
  { icon: "box", chose: "A container per team env, a key per app", over: "tags only", why: "Direct vendors have no tags; every bill names its container." },
  { icon: "history", chose: "Dated attribution", over: "rebuilding history", why: "Reported months never shift; the current view is one toggle." },
  { icon: "tag", chose: "Ids in names, cost center as a tag", over: "free-form names", why: "Accounts can't be renamed; cost centers change." },
  { icon: "check", chose: "Great Expectations (GX) on every refresh", over: "hand-written asserts", why: "Declarative suites, per-expectation results, tested invariants." },
  { icon: "lock", chose: "Month close + logged restatements", over: "frozen or silently changing numbers", why: "Providers correct old months; every change is explained." },
  { icon: "code", chose: "Everything in Pulumi from one registry", over: "click-ops", why: "Names, tags, keys and lake dimensions can't drift apart." },
];

export const NOT_YET = ["Invoice reconciliation", "Dedicated data account", "Cloud usage metrics", "Gateway request metadata", "Provisioned throughput", "Write-audit-publish"];

export const GX_FRAMES: { frame: string; kind: "aggregate" | "rows"; checks: string[]; count: number; warn?: boolean }[] = [
  { frame: "staging_vs_silver", kind: "aggregate", checks: ["enrichment_conservation"], count: 3 },
  { frame: "silver_vs_gold", kind: "aggregate", checks: ["silver_gold_conservation"], count: 4 },
  { frame: "monthly_vs_daily", kind: "aggregate", checks: ["monthly_daily_conservation"], count: 1 },
  { frame: "cost_line", kind: "rows", checks: ["line_id_unique", "fx_coverage", "valid_values", "unmapped_models"], count: 9 },
  { frame: "usage_line", kind: "rows", checks: ["line_id_unique", "valid_values", "unmapped_models"], count: 9 },
  { frame: "spend_monthly", kind: "rows", checks: ["drivers_exact"], count: 1 },
  { frame: "attribution", kind: "aggregate", checks: ["attribution_coverage"], count: 1, warn: true },
  { frame: "reconciliation", kind: "rows", checks: ["reconciliation"], count: 1, warn: true },
];
