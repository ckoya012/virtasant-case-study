import type { LogoName } from "@/components/logo"
import { EDGES, TABLES } from "./content"
import samples from "./samples.json"

/*
 * Every landing dataset and table, and what each one is made from.
 *   landing -> bronze   the collectors and loaders (openai.py, anthropic.py, gcp_billing.py, azure_focus.py, aws_cur.py, fx.py, history.py)
 *   bronze -> silver    sources.py, and history.py for the dim_ tables
 *   silver -> gold      sql/gold/*.sql; closing.py for month_close and restatements
 * Rows: scripts/samples.py, read from the live lake.
 */
export type Layer = "landing" | "bronze" | "silver" | "gold"
type Cell = string | number | boolean | null
export interface Sample {
  /** Tables: rows in the lake, and columns in the full table. */
  total?: number
  width?: number
  /** Landing: files in the folder, and the one shown. */
  files?: number
  file?: string
  head?: string[]
  rows?: Cell[][]
  json?: string[]
  /** How many of the first rows are the Azure line this page follows. */
  pinned?: number
  /** Only the AI lines of a bill that covers everything. */
  ai?: boolean
}
const SAMPLES = samples as unknown as Record<string, Sample>

export interface Node {
  id: string
  layer: Layer
  what: string
  logo?: LogoName
  /** Grid place in the map: column and row. */
  col: number
  row: number
  sample: Sample
}

const meaning = (id: string) => `One row is ${TABLES.find((t) => t.id === id)?.row}.`
const node = (
  layer: Layer,
  id: string,
  col: number,
  row: number,
  what = meaning(id),
  logo?: LogoName,
): Node => ({ id, layer, col, row, what, logo, sample: SAMPLES[`${layer}.${id}`] })

export const NODES: Node[] = [
  node(
    "landing",
    "openai/costs",
    0,
    0,
    "One line is a daily cost for one key, model and token type.",
    "logos:openai-icon",
  ),
  node(
    "landing",
    "anthropic/cost",
    0,
    1,
    "One line is an hourly cost for one key and model, in cents.",
    "thesvg:anthropic",
  ),
  node(
    "landing",
    "gcp/billing",
    0,
    2,
    "One line is an hourly charge from Google's billing export.",
    "thesvg:google-cloud",
  ),
  node(
    "landing",
    "azure/focus",
    0,
    3,
    "One row is a daily charge from Azure's cost export.",
    "thesvg:microsoft-azure",
  ),
  node(
    "landing",
    "aws/cur",
    0,
    4,
    "One row is an hourly charge from AWS's Cost and Usage Report.",
    "thesvg:aws",
  ),
  node(
    "landing",
    "openai/usage",
    0,
    5,
    "One line is an hour of tokens for one key and model.",
    "logos:openai-icon",
  ),
  node(
    "landing",
    "anthropic/usage",
    0,
    6,
    "One line is an hour of tokens for one key and model.",
    "thesvg:anthropic",
  ),
  node("landing", "fx/bank-of-canada", 0, 7, "One line is a day of exchange rates."),
  node("landing", "_dims", 0, 8, "The team and app list, written by Pulumi.", "logos:pulumi-icon"),
  node(
    "bronze",
    "openai_costs",
    1,
    0,
    "One row is a daily cost for one key, model and token type.",
  ),
  node(
    "bronze",
    "anthropic_cost",
    1,
    1,
    "One row is an hourly cost for one key and model, still in cents.",
  ),
  node("bronze", "gcp_billing", 1, 2, "One row is an hourly charge, still in Canadian dollars."),
  node("bronze", "azure_costs", 1, 3, "One row is a daily charge, still in Canadian dollars."),
  node("bronze", "aws_cur", 1, 4, "One row is an hourly charge."),
  node("bronze", "openai_usage", 1, 5, "One row is an hour of tokens for one key and model."),
  node("bronze", "anthropic_usage", 1, 6, "One row is an hour of tokens for one key and model."),
  node("bronze", "fx_rates", 1, 7, "One row is a published rate for one currency and day."),
  node(
    "bronze",
    "registry_snapshots",
    1,
    8,
    "One row is a version of the team, app and key lists.",
  ),
  node("silver", "fx_daily", 2, 3.5),
  node("silver", "dim_key", 2, 4.5),
  node("silver", "dim_app", 2, 5.5),
  node("silver", "dim_team_env", 2, 6.5),
  node("silver", "dim_scope", 2, 7.5),
  node("silver", "dim_model", 2, 8.5),
  node("silver", "cost_line", 3, 0),
  node("silver", "usage_line", 3, 7.5),
  node("gold", "spend_daily", 4, 0),
  node("gold", "spend_monthly", 4, 1),
  node("gold", "budget_monthly", 4, 2),
  node("gold", "model_unit_cost_daily", 4, 3),
  node("gold", "reconciliation_daily", 4, 4),
  node("gold", "usage_daily", 4, 5),
  node("gold", "dq_results", 4, 7, "One row is one check in one run. The 29 checks write it."),
  node(
    "gold",
    "pipeline_health",
    4,
    8,
    "One row is how fresh one source or script is. The monitor writes it.",
  ),
  node("gold", "month_close", 5, 0, "One row is a team's spend on one channel in a closed month."),
  node(
    "gold",
    "restatements",
    5,
    1,
    "One row is a change to a closed month. There have been none.",
  ),
]

export const LINEAGE: [string, string][] = [
  ["openai/costs", "openai_costs"],
  ["anthropic/cost", "anthropic_cost"],
  ["gcp/billing", "gcp_billing"],
  ["azure/focus", "azure_costs"],
  ["aws/cur", "aws_cur"],
  ["openai/usage", "openai_usage"],
  ["anthropic/usage", "anthropic_usage"],
  ["fx/bank-of-canada", "fx_rates"],
  ["_dims", "registry_snapshots"],
  ...["openai_costs", "anthropic_cost", "gcp_billing", "azure_costs", "aws_cur"].map(
    (b): [string, string] => [b, "cost_line"],
  ),
  ...["openai_usage", "anthropic_usage"].map((b): [string, string] => [b, "usage_line"]),
  ["fx_rates", "fx_daily"],
  ...["dim_key", "dim_app", "dim_team_env", "dim_scope", "dim_model"].map((d): [string, string] => [
    "registry_snapshots",
    d,
  ]),
  ...EDGES,
  // Who owns the app today, beside who owned it on the day.
  ...["spend_daily", "usage_daily"].flatMap((g): [string, string][] => [
    ["dim_app", g],
    ["dim_team_env", g],
  ]),
  ["dim_team_env", "budget_monthly"],
  ["spend_daily", "month_close"],
  ["spend_daily", "restatements"],
  ["month_close", "restatements"],
]

/** Everything a table is made from, and everything made from it. */
export function related(id: string): Set<string> {
  const walk = (from: 0 | 1) => {
    const seen = new Set([id])
    for (const at of seen) for (const e of LINEAGE) if (e[from] === at) seen.add(e[1 - from])
    return seen
  }
  return new Set([...walk(0), ...walk(1)])
}
