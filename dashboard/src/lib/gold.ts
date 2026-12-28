import "server-only";

import { query, type Row } from "./athena";
import type {
  BudgetRow,
  Dataset,
  DqRow,
  HealthRow,
  MockRow,
  MonthlyRow,
  ReconRow,
  SpendRow,
  UnitRow,
  UsageRow,
} from "./types";

/** Live data: the gold tables, read whole (aggregates: tens of thousands of rows). lib/dataset.ts caches them. */
const LAKE = `"s3tablescatalog/helias-billing"`;
const GOLD = `${LAKE}.gold`;
const SILVER = `${LAKE}.silver`;

const s = (v: unknown) => (v === null || v === undefined ? "" : String(v));
const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const nn = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const day = (v: unknown) => s(v).slice(0, 10);
/**
 * Athena returns timestamps as "2026-12-25 16:09:48.781000 UTC", which only Chrome's
 * lenient Date parser accepts (Safari and Firefox give Invalid Date). Emit ISO 8601 UTC.
 */
export function isoTimestamp(v: unknown): string {
  const raw = s(v).trim();
  const m = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2})(\.\d+)?(?: ?(?:UTC|Z|([+-]\d{2}:?\d{2})))?$/.exec(
    raw,
  );
  if (!m) return raw;
  const ms = (m[3] ?? ".000").slice(0, 4).padEnd(4, "0");
  const offset = m[4] ? (m[4].includes(":") ? m[4] : `${m[4].slice(0, 3)}:${m[4].slice(3)}`) : "Z";
  return new Date(`${m[1]}T${m[2]}${ms}${offset}`).toISOString();
}
const or = (v: unknown, fallback: string) => s(v) || fallback;
const dept = (r: Row, col = "department") => s(r[col]) || (s(r.team) ? "(outside registry)" : "(no owner)");

const org = (r: Row) => ({
  teamEnv: or(r.team_env, "(none)"),
  team: or(r.team, "(none)"),
  department: dept(r),
  costCenter: or(r.cost_center, "(none)"),
  env: or(r.env, "(none)"),
  curTeamEnv: or(r.current_team_env ?? r.team_env, "(none)"),
  curDepartment: s(r.current_department) || dept(r),
  curCostCenter: or(r.current_cost_center ?? r.cost_center, "(none)"),
});
const app = (r: Row) => ({
  app: or(r.app_id, "(no app)"),
  appName: s(r.app_short_name) || s(r.app_id) || "(no app)",
});
const model = (r: Row) => ({
  model: or(r.model, "(unknown)"),
  vendor: or(r.model_vendor, "other"),
  family: or(r.model_family, s(r.model) || "(unknown)"),
});

const spend = (r: Row): SpendRow => ({
  d: day(r.usage_date),
  month: day(r.usage_month),
  channel: s(r.channel),
  channelType: s(r.channel_type),
  ...org(r),
  ...app(r),
  ...model(r),
  tokenType: s(r.token_type),
  attribution: s(r.attribution),
  retired: r.key_retired === true,
  usd: n(r.cost_usd),
  listUsd: n(r.list_cost_usd),
  unconverted: n(r.cost_unconverted),
  tokens: n(r.tokens),
});

const usage = (r: Row): UsageRow => ({
  d: day(r.usage_date),
  month: day(r.usage_month),
  channel: s(r.channel),
  channelType: s(r.channel_type),
  ...org(r),
  ...app(r),
  ...model(r),
  attribution: s(r.attribution),
  input: n(r.input_tokens),
  cached: n(r.cached_input_tokens),
  cacheWrite: n(r.cache_write_tokens),
  output: n(r.output_tokens),
  requests: n(r.requests),
});

const unit = (r: Row): UnitRow => ({
  d: day(r.usage_date),
  month: day(r.usage_month),
  channel: s(r.channel),
  channelType: s(r.channel_type),
  ...model(r),
  usd: n(r.cost_usd),
  listUsd: n(r.list_cost_usd),
  tokens: n(r.tokens),
  requests: n(r.requests),
  inputPerM: nn(r.input_usd_per_mtok),
  outputPerM: nn(r.output_usd_per_mtok),
});

const monthly = (r: Row): MonthlyRow => ({
  month: day(r.usage_month),
  channel: s(r.channel),
  channelType: s(r.channel_type),
  teamEnv: or(r.team_env, "(none)"),
  team: or(r.team, "(none)"),
  department: dept(r),
  costCenter: or(r.cost_center, "(none)"),
  env: or(r.env, "(none)"),
  ...app(r),
  ...model(r),
  status: s(r.status) as MonthlyRow["status"],
  usd: n(r.spend_usd),
  listUsd: n(r.list_spend_usd),
  tokens: n(r.tokens),
  prevUsd: n(r.prev_spend_usd),
  prevTokens: n(r.prev_tokens),
  volume: n(r.volume_usd),
  price: n(r.price_usd),
  fresh: n(r.new_usd),
  stopped: n(r.stopped_usd),
  other: n(r.other_usd),
});

const budget = (r: Row): BudgetRow => ({
  month: day(r.usage_month),
  teamEnv: s(r.team_env),
  team: s(r.team),
  department: dept(r),
  costCenter: s(r.cost_center),
  env: s(r.env),
  budget: n(r.budget_usd),
  spend: n(r.spend_usd),
  forecast: n(r.forecast_usd),
  daysElapsed: n(r.days_elapsed),
  daysInMonth: n(r.days_in_month),
});

const recon = (r: Row): ReconRow => ({
  d: day(r.usage_date),
  channel: s(r.channel),
  teamEnv: or(r.team_env, "(none)"),
  model: s(r.model),
  metric: s(r.metric),
  usageApi: nn(r.usage_api_value),
  billing: nn(r.billing_value),
  deltaPct: nn(r.delta_pct),
  status: s(r.status) as ReconRow["status"],
});

const dq = (r: Row): DqRow => ({
  check: s(r.check_name),
  scope: s(r.scope),
  status: s(r.status) as DqRow["status"],
  observed: n(r.observed),
  expected: n(r.expected),
  detail: s(r.detail),
  runAt: isoTimestamp(r.run_at),
});

const health = (r: Row): HealthRow => ({
  source: s(r.source),
  kind: s(r.kind) as HealthRow["kind"],
  lastAt: isoTimestamp(r.last_commit_at) || null,
  ageHours: n(r.age_hours),
  slaHours: n(r.sla_hours),
  status: s(r.status) as HealthRow["status"],
});

/** Tables that may not exist yet (written once a month closes or a restatement happens). */
async function optional(sql: string): Promise<Row[]> {
  try {
    return await query(sql);
  } catch (err) {
    if (err instanceof Error && /TABLE_NOT_FOUND|does not exist/.test(err.message)) return [];
    throw err;
  }
}

/**
 * Rows by day, then by their dimensions. The browser reads the first and last day off the ends, and
 * neighbours that repeat each other compress better.
 */
function sorted<T extends { d: string }>(rows: T[], ...then: (keyof T)[]): T[] {
  const keys: (keyof T)[] = ["d", ...then];
  return rows.sort((a, b) => {
    for (const k of keys) if (a[k] !== b[k]) return a[k] < b[k] ? -1 : 1;
    return 0;
  });
}

export async function loadGold(): Promise<Dataset> {
  const g = GOLD;
  const [sp, us, un, mo, bu, re, dqr, he, cl, rs, mk] = await Promise.all([
    query(`SELECT * FROM ${g}.spend_daily`),
    query(`SELECT * FROM ${g}.usage_daily`),
    query(`SELECT * FROM ${g}.model_unit_cost_daily`),
    query(`SELECT * FROM ${g}.spend_monthly`),
    query(`SELECT * FROM ${g}.budget_monthly`),
    query(`SELECT * FROM ${g}.reconciliation_daily`),
    query(
      `SELECT * FROM ${g}.dq_results WHERE run_id = (SELECT max_by(run_id, run_at) FROM ${g}.dq_results)`,
    ),
    optional(`SELECT * FROM ${g}.pipeline_health`),
    optional(`SELECT * FROM ${g}.month_close`),
    optional(`SELECT * FROM ${g}.restatements`),
    // The last day with mock lines, per provider (infra: backfill.py, rolled forward hourly).
    optional(
      `SELECT provider, max(usage_date) AS through FROM ${SILVER}.cost_line WHERE bronze_source LIKE 'backfill/%' GROUP BY 1`,
    ),
  ]);
  const spendRows = sorted(sp.map(spend), "channel", "teamEnv", "app", "model", "tokenType");
  return {
    loadedAt: new Date().toISOString(),
    firstDay: spendRows[0]?.d ?? "",
    spend: spendRows,
    usage: sorted(us.map(usage), "channel", "teamEnv", "app", "model"),
    unit: sorted(un.map(unit), "channel", "model"),
    monthly: mo.map(monthly),
    budget: bu.map(budget),
    recon: sorted(re.map(recon), "channel", "teamEnv", "model", "metric"),
    dq: dqr.map(dq),
    health: he.map(health),
    closes: cl.map((r) => ({
      month: day(r.usage_month),
      closedAt: isoTimestamp(r.closed_at),
      teamEnv: s(r.team_env),
      costCenter: s(r.cost_center),
      channel: s(r.channel),
      usd: n(r.spend_usd),
    })),
    restatements: rs.map((r) => ({
      detectedAt: isoTimestamp(r.detected_at),
      month: day(r.usage_month),
      teamEnv: s(r.team_env),
      costCenter: s(r.cost_center),
      channel: s(r.channel),
      closedUsd: n(r.closed_usd),
      currentUsd: n(r.current_usd),
      deltaUsd: n(r.delta_usd),
    })),
    mock: mk.map((r): MockRow => ({ provider: s(r.provider), through: day(r.through) })),
  };
}
