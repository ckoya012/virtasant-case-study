/*
 * Figures read from the live lake (Athena, workgroup helias-billing) on 26 Dec 2026 UTC.
 * Dollar history before each provider's first real bill is backfilled mock data run through
 * the real pipeline (infra/billing/collectors/.../backfill.py), and the page says so.
 */
import type { ChannelId } from "./content"

/** gold.spend_daily: USD per month, 2026, [direct vendors, clouds]. */
export const MONTHS: { m: string; direct: number; cloud: number }[] = [
  { m: "Jan", direct: 3130 + 230 + 1068, cloud: 277 + 1649 + 81 },
  { m: "Feb", direct: 2504 + 228 + 1007, cloud: 430 + 1193 + 101 },
  { m: "Mar", direct: 2845 + 281 + 1384, cloud: 336 + 1345 + 91 },
  { m: "Apr", direct: 2830 + 271 + 1294, cloud: 301 + 1435 + 100 },
  { m: "May", direct: 2954 + 289 + 1762, cloud: 321 + 1419 + 105 },
  { m: "Jun", direct: 2931 + 754 + 2383, cloud: 324 + 1504 + 247 },
  { m: "Jul", direct: 3048 + 988 + 2723, cloud: 352 + 1721 + 326 },
  { m: "Aug", direct: 1885 + 723 + 2025, cloud: 285 + 1269 + 258 },
  { m: "Sep", direct: 2371 + 1278 + 3026, cloud: 485 + 1611 + 458 },
  { m: "Oct", direct: 2362 + 1663 + 2450, cloud: 398 + 1849 + 608 },
  { m: "Nov", direct: 2430 + 1332 + 3125, cloud: 371 + 2182 + 364 },
]

/** gold.spend_daily: USD, January to November 2026, top five and the rest. */
export const SPLITS: { by: string; rows: [string, number][] }[] = [
  {
    by: "By team",
    rows: [
      ["Storefront", 21156],
      ["AI Platform", 18780],
      ["Customer Care", 17820],
      ["Content Studio", 7500],
      ["Trend Studio", 6832],
      ["4 others", 11279],
    ],
  },
  {
    by: "By app",
    rows: [
      ["llm-gateway", 18780],
      ["care-bot", 17476],
      ["fit-advisor", 11441],
      ["search", 9715],
      ["copywriter", 7500],
      ["Others", 18456],
    ],
  },
  {
    by: "By model",
    rows: [
      ["Claude Haiku 4.5", 21655],
      ["GPT-5.5", 14203],
      ["Claude Sonnet 4.6", 9273],
      ["Claude Sonnet 4.5", 5195],
      ["GPT-4.1 mini", 4380],
      ["18 others", 28662],
    ],
  },
]

/** November 2026. Haiku: $1,806.16 billed by Bedrock, less the same tokens at the direct price (1/1.1). */
export const WASTE: { usd: number; what: string }[] = [
  { usd: 164, what: "Claude Haiku bought on Bedrock instead of direct" },
  { usd: 37, what: "Customer Care calls to Bedrock with no app name" },
  { usd: 0, what: "Calls with no team" },
  { usd: 0, what: "Retired keys still spending" },
  { usd: 0, what: "Development and test" },
]

/** gold.spend_monthly, January against November 2026. Usage: the extra tokens (8.432B to 10.720B, Anthropic's
 *  from its usage API) at January's average price. Pricier models: the rest. The same model on the same channel
 *  cost the same in both months, so price is not a cause. */
export const BRIDGE: { name: string; usd: number; total?: true }[] = [
  { name: "January", usd: 6435, total: true },
  { name: "More usage", usd: 1746 },
  { name: "Pricier models", usd: 1622 },
  { name: "November", usd: 9803, total: true },
]

/** gold.spend_monthly tokens and gold.usage_daily requests, January and November 2026. Bills carry no request
 *  count, so requests cover the two providers with a usage API. */
export const USAGE: { name: string; from: string; to: string }[] = [
  { name: "Tokens", from: "8.4B", to: "10.7B" },
  { name: "Requests, OpenAI and Anthropic", from: "59M", to: "83M" },
]

/** USD per 1M input tokens and output tokens, Nov 2026. Anthropic's cost report has no token split,
 *  so its direct price is Anthropic's list price; it reproduces the billed total for the month. */
export const PRICES: {
  model: string
  a: [ChannelId, number, number]
  b: [ChannelId, number, number]
  gap: string
}[] = [
  { model: "Claude Haiku 4.5", a: ["anthropic", 1.0, 5.0], b: ["bedrock", 1.1, 5.5], gap: "+10%" },
  { model: "GPT-4.1 mini", a: ["openai", 0.4, 1.6], b: ["azure-openai", 0.403, 1.613], gap: "+1%" },
  {
    model: "Gemini 3.8 Flash",
    a: ["gemini", 1.457, 7.285],
    b: ["vertex", 1.457, 7.286],
    gap: "Same",
  },
]

/** silver.cost_line: USD by channel and by how the line was tied to its owner, all history. */
export const FLOWS: { from: ChannelId; to: Method; usd: number }[] = [
  { from: "openai", to: "key", usd: 31463 },
  { from: "anthropic", to: "key", usd: 49919 },
  { from: "gemini", to: "project", usd: 9767 },
  { from: "vertex", to: "tag", usd: 3173 },
  { from: "azure-openai", to: "tag", usd: 6201 },
  { from: "bedrock", to: "tag", usd: 3050 },
  { from: "bedrock", to: "resource", usd: 23010 },
  { from: "bedrock", to: "team", usd: 630 },
]
export type Method = "key" | "project" | "tag" | "resource" | "team"
export const METHODS: { id: Method; name: string }[] = [
  { id: "key", name: "The app's API key" },
  { id: "project", name: "The app's Google project" },
  { id: "tag", name: "The app's tag or label" },
  { id: "resource", name: "The app's Bedrock profile" },
  { id: "team", name: "Team only, no app" },
]

/** gold.reconciliation_daily, settled days. The 4 are planted test cases in the backfill. */
export const RECONCILED = { match: 14960, settled: 14964 }

/** One real line from each bill for 24 December 2026 (read 27 December), followed bronze -> silver.cost_line -> gold.spend_daily.
 *  OpenAI's is a backfilled line for 17 December, labelled mock: its real lines for Helias apps are billed at $0.
 *  The gold figure is the whole row: its line_count is `lines`. Account, project and key ids are left out. */
export interface BillLine {
  bill: { value: string; name: string; amount: string }
  silver: { value: string; why: string; owner: string }
  gold: { value: string; what: string; lines: string }
}
const CAD: Pick<BillLine["silver"], "value" | "why"> = {
  value: "÷ 1.4339",
  why: "That day's Canadian dollar rate",
}
export const BILL_LINES: Record<ChannelId, BillLine> = {
  openai: {
    bill: {
      value: "$2.65",
      name: "gpt-5.5-2026-04-23, input",
      amount: "529,719 tokens. Mock line, 17 December",
    },
    silver: {
      value: "gpt-5.5",
      why: "The date comes off the model name",
      owner: "API key belongs to trend-radar, Trend Studio",
    },
    gold: {
      value: "$2.65",
      what: "529,719 input tokens of gpt-5.5",
      lines: "1 line that day, one row",
    },
  },
  anthropic: {
    bill: { value: "0.104 cents", name: "claude-opus-5-6", amount: "5 requests, no token count" },
    silver: {
      value: "÷ 100",
      why: "Cents become dollars",
      owner: "API key belongs to care-bot, Customer Care",
    },
    gold: {
      value: "$0.001664",
      what: "All token types of claude-opus-5.6",
      lines: "4 lines that day become one row",
    },
  },
  gemini: {
    bill: {
      value: "C$0.000064",
      name: "Generate content output token count gemini 3.8 flash text",
      amount: "12 “requests”, which are really tokens",
    },
    silver: { ...CAD, owner: "Project app3101 is trend-radar, Trend Studio" },
    gold: {
      value: "$0.000141",
      what: "38 output tokens of gemini-3.8-flash",
      lines: "3 lines that day become one row",
    },
  },
  vertex: {
    bill: {
      value: "C$0.000001",
      name: "Gemini 3.8 Flash Global Text Input - Predictions",
      amount: "C$0.000002, less a credit",
    },
    silver: { ...CAD, owner: "Label app1301 is llm-gateway, AI Platform" },
    gold: {
      value: "$0.0000007",
      what: "1 input token of gemini-3.8-flash",
      lines: "1 line that day, one row",
    },
  },
  "azure-openai": {
    bill: { value: "C$0.000110", name: "gpt 4.1 mini Inp glbl Tokens", amount: "192 units" },
    silver: { ...CAD, owner: "Tag app3102 is sketch-gen, Trend Studio" },
    gold: {
      value: "$0.0000767",
      what: "192 input tokens of gpt-4.1-mini",
      lines: "1 line that day, one row",
    },
  },
  bedrock: {
    bill: {
      value: "$0.0000858",
      name: "USE1-MP:USE1_InputTokenCount-Units",
      amount: "0.000078 of 1M tokens",
    },
    silver: {
      value: "× 1,000,000",
      why: "78 tokens of claude-haiku-4.5",
      owner: "Profile belongs to care-bot, Customer Care",
    },
    gold: {
      value: "$0.000376",
      what: "342 input tokens of claude-haiku-4.5",
      lines: "9 lines that day become one row",
    },
  },
}
