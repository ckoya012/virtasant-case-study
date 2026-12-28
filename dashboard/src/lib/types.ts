/**
 * The dashboard's data contract: one row type per gold table it reads (infra/billing/
 * collectors/src/helias_collectors/sql/gold, contracts.py). Dates are ISO "YYYY-MM-DD";
 * money is USD, billed unless named list*.
 */

/** gold.spend_daily: day x channel x team env x app x model x token type x attribution. */
export interface SpendRow {
  d: string;
  month: string;
  channel: string;
  channelType: string;
  teamEnv: string;
  team: string;
  department: string;
  costCenter: string;
  env: string;
  curTeamEnv: string;
  curDepartment: string;
  curCostCenter: string;
  app: string;
  appName: string;
  model: string;
  vendor: string;
  family: string;
  tokenType: string;
  attribution: string;
  retired: boolean;
  usd: number;
  listUsd: number;
  unconverted: number;
  tokens: number;
}

/** gold.usage_daily: usage-API tokens by type and requests (direct vendors). */
export interface UsageRow {
  d: string;
  month: string;
  channel: string;
  channelType: string;
  teamEnv: string;
  team: string;
  department: string;
  costCenter: string;
  env: string;
  curTeamEnv: string;
  curDepartment: string;
  curCostCenter: string;
  app: string;
  appName: string;
  model: string;
  vendor: string;
  family: string;
  attribution: string;
  input: number;
  cached: number;
  cacheWrite: number;
  output: number;
  requests: number;
}

/** gold.model_unit_cost_daily: price for the same work. */
export interface UnitRow {
  d: string;
  month: string;
  channel: string;
  channelType: string;
  model: string;
  vendor: string;
  family: string;
  usd: number;
  listUsd: number;
  tokens: number;
  requests: number;
  inputPerM: number | null;
  outputPerM: number | null;
}

/** gold.spend_monthly: month over month, zero-filled, with an exact decomposition. */
export interface MonthlyRow {
  month: string;
  channel: string;
  channelType: string;
  teamEnv: string;
  team: string;
  department: string;
  costCenter: string;
  env: string;
  app: string;
  appName: string;
  model: string;
  vendor: string;
  family: string;
  status: "continuing" | "new" | "stopped";
  usd: number;
  listUsd: number;
  tokens: number;
  prevUsd: number;
  prevTokens: number;
  volume: number;
  price: number;
  fresh: number;
  stopped: number;
  other: number;
}

/** gold.budget_monthly: budget vs actual per team env and month. */
export interface BudgetRow {
  month: string;
  teamEnv: string;
  team: string;
  department: string;
  costCenter: string;
  env: string;
  budget: number;
  spend: number;
  forecast: number;
  daysElapsed: number;
  daysInMonth: number;
}

/** gold.reconciliation_daily: usage API vs billing API. */
export interface ReconRow {
  d: string;
  channel: string;
  teamEnv: string;
  model: string;
  metric: string;
  usageApi: number | null;
  billing: number | null;
  deltaPct: number | null;
  status: "match" | "mismatch" | "billing_only" | "usage_only" | "provisional";
}

/** gold.dq_results (latest run). */
export interface DqRow {
  check: string;
  scope: string;
  status: "pass" | "warn" | "fail";
  observed: number;
  expected: number;
  detail: string;
  runAt: string;
}

/** gold.pipeline_health: freshness per source and collector. */
export interface HealthRow {
  source: string;
  kind: "data" | "collector";
  lastAt: string | null;
  ageHours: number;
  slaHours: number;
  status: "ok" | "stale";
}

/** gold.month_close and gold.restatements. */
export interface CloseRow {
  month: string;
  closedAt: string;
  teamEnv: string;
  costCenter: string;
  channel: string;
  usd: number;
}
export interface RestatementRow {
  detectedAt: string;
  month: string;
  teamEnv: string;
  costCenter: string;
  channel: string;
  closedUsd: number;
  currentUsd: number;
  deltaUsd: number;
}

/** Per provider, the last day with mock lines (bronze rows whose _source starts with backfill/).
 * The mock traffic is rolled forward hourly, so this is normally today; real lines add to it. */
export interface MockRow {
  provider: string;
  through: string;
}

/** Where the browser gets the dataset (app/api/data). */
export const DATA_URL = "/api/data";

export interface Dataset {
  loadedAt: string;
  /** The first day with spend. */
  firstDay: string;
  /** Oldest day first (as are usage, unit and recon). */
  spend: SpendRow[];
  usage: UsageRow[];
  unit: UnitRow[];
  monthly: MonthlyRow[];
  budget: BudgetRow[];
  recon: ReconRow[];
  dq: DqRow[];
  health: HealthRow[];
  closes: CloseRow[];
  restatements: RestatementRow[];
  mock: MockRow[];
  /** Set when live data couldn't load: the UI says so rather than showing zeros. */
  error?: string;
}

/** Dimensions available as filters and group-bys (keys of SpendRow). */
export const DIMENSIONS = {
  department: "Department",
  team: "Team",
  teamEnv: "Team env",
  costCenter: "Cost center",
  env: "Env",
  app: "App",
  channel: "Channel",
  channelType: "Channel type",
  vendor: "Model vendor",
  family: "Model family",
  model: "Model",
  tokenType: "Token type",
  attribution: "Attribution",
} as const satisfies Partial<Record<keyof SpendRow, string>>;
export type Dimension = keyof typeof DIMENSIONS;
