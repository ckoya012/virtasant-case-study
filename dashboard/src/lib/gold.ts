import "server-only";

import { query, type Row } from "./athena";
import type {
  BudgetRow,
  Dataset,
  DqRow,
  HealthRow,
  LakeSource,
  MonthlyRow,
  ReconRow,
  SpendRow,
  UnitRow,
  UsageRow,
} from "./types";

/**
 * Live data: the gold tables, read whole (aggregates: thousands of rows) and cached per
 * process. Gold changes at most every 5 minutes; after the first load, requests are served
 * from memory while one background refresh runs (stale-while-revalidate).
 */
/** The gold namespace of each lake tier (infra: lake.py LAKE_TIER). */
const GOLD: Record<LakeSource, string> = {
  live: `"s3tablescatalog/helias-billing".gold`,
  demo: `"s3tablescatalog/helias-billing".demo_gold`,
};
const TTL_MS = Number(process.env.GOLD_CACHE_TTL_MS ?? 120_000);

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

async function load(source: LakeSource): Promise<Dataset> {
  const g = GOLD[source];
  const [sp, us, un, mo, bu, re, dqr, he, cl, rs] = await Promise.all([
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
  ]);
  return {
    source,
    loadedAt: new Date().toISOString(),
    spend: sp.map(spend),
    usage: us.map(usage),
    unit: un.map(unit),
    monthly: mo.map(monthly),
    budget: bu.map(budget),
    recon: re.map(recon),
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
  };
}

// One cache per process and lake tier: Next bundles each route separately, so module state would
// be duplicated per route. globalThis is shared.
type Cache = { data: Dataset | null; at: number; inflight: Promise<Dataset> | null };
const shared = globalThis as { __heliasGold?: Record<LakeSource, Cache> };
shared.__heliasGold ??= {
  live: { data: null, at: 0, inflight: null },
  demo: { data: null, at: 0, inflight: null },
};
const caches = shared.__heliasGold;

function refresh(source: LakeSource): Promise<Dataset> {
  const cache = caches[source];
  cache.inflight ??= load(source)
    .then((data) => {
      cache.data = data;
      cache.at = Date.now();
      return data;
    })
    .finally(() => {
      cache.inflight = null;
    });
  return cache.inflight;
}

/** A lake tier's gold tables; an empty dataset carrying `error` if Athena fails on a cold start. */
export async function lakeDataset(source: LakeSource): Promise<Dataset> {
  const cache = caches[source];
  if (cache.data) {
    if (Date.now() - cache.at > TTL_MS) refresh(source).catch(() => {});
    return cache.data;
  }
  try {
    return await refresh(source);
  } catch (err) {
    return {
      source,
      loadedAt: new Date().toISOString(),
      spend: [],
      usage: [],
      unit: [],
      monthly: [],
      budget: [],
      recon: [],
      dq: [],
      health: [],
      closes: [],
      restatements: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
