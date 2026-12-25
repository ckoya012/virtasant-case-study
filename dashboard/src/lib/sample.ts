import type {
  BudgetRow,
  CloseRow,
  Dataset,
  DqRow,
  HealthRow,
  MonthlyRow,
  ReconRow,
  RestatementRow,
  SpendRow,
  UnitRow,
  UsageRow,
} from "./types";

/**
 * Sample data in exactly the gold shapes: 210 days of plausible Helias AI use, for exercising
 * the views before real history exists. Seeded (the same story every load) and always badged
 * SAMPLE in the UI. Monthly drivers use the same decomposition as gold/spend_monthly.sql.
 *
 * Stories: copywriter moves gpt-4o -> gpt-4.1-mini on day 120 (price falls, usage rises);
 * trend-radar compounds ~1.2%/day (volume); care-bot's answers lengthen from day 150 (mix);
 * Claude / GPT / Gemini each through several channels (price for the same work); waste: an
 * unowned project, a retired key, demand-ai never caching, a shared Bedrock profile called
 * directly; trust: a reconciliation mismatch, closed months and one restatement.
 */

const DAYS = 210;
const PRICE: Record<string, Record<string, [number, number]>> = {
  openai: {
    "gpt-4.1-mini": [0.4, 1.6],
    "gpt-4o": [2.5, 10],
    "gpt-5.5": [1.25, 10],
    "text-embedding-3-small": [0.02, 0],
  },
  "azure-openai": { "gpt-4.1-mini": [0.44, 1.76], "gpt-4o": [2.75, 11] },
  anthropic: { "claude-haiku-4.5": [1, 5], "claude-sonnet-4.5": [3, 15] },
  bedrock: {
    "claude-haiku-4.5": [1, 5],
    "claude-sonnet-4.5": [3.3, 16.5],
    "nova-micro": [0.035, 0.14],
    "nova-lite": [0.06, 0.24],
  },
  vertex: { "gemini-2.5-flash": [0.3, 2.5], "gemini-2.5-pro": [1.25, 10], "claude-sonnet-4.5": [3, 15] },
  gemini: { "gemini-2.5-flash": [0.3, 2.5], "gemini-2.5-pro": [1.25, 10] },
};
const FAMILY = (m: string) =>
  m.startsWith("claude-haiku")
    ? "claude-haiku"
    : m.startsWith("claude-sonnet")
      ? "claude-sonnet"
      : m.startsWith("gemini-2.5")
        ? "gemini-2.5"
        : m.startsWith("nova")
          ? "nova"
          : m.startsWith("text-embedding")
            ? "text-embedding-3"
            : m.replace(/-mini$/, "");
const VENDOR = (m: string) =>
  m.startsWith("claude")
    ? "anthropic"
    : m.startsWith("gemini")
      ? "google"
      : m.startsWith("nova")
        ? "amazon"
        : "openai";
const ATTRIBUTION: Record<string, string> = {
  openai: "api-key",
  anthropic: "api-key",
  "azure-openai": "resource-tag",
  bedrock: "resource-id",
  vertex: "request-label",
  gemini: "app-project",
};
const CLOUD = new Set(["bedrock", "azure-openai", "vertex"]);

interface Team {
  slug: string;
  department: string;
  costCenter: string;
  budget: number;
}
const TEAMS: Team[] = [
  { slug: "ai-platform", department: "technology", costCenter: "cc-1300", budget: 2600 },
  { slug: "storefront", department: "ecommerce", costCenter: "cc-2100", budget: 2500 },
  { slug: "customer-care", department: "ecommerce", costCenter: "cc-2200", budget: 2000 },
  { slug: "trend-studio", department: "design", costCenter: "cc-3100", budget: 1100 },
  { slug: "demand-planning", department: "supply-chain", costCenter: "cc-4100", budget: 700 },
  { slug: "fulfillment", department: "supply-chain", costCenter: "cc-4200", budget: 400 },
  { slug: "store-ops", department: "retail-operations", costCenter: "cc-5100", budget: 300 },
  { slug: "content-studio", department: "marketing", costCenter: "cc-6100", budget: 1300 },
  { slug: "fpa", department: "corporate", costCenter: "cc-7100", budget: 200 },
];

interface Plan {
  team: string;
  app: string;
  name: string;
  channel: string;
  model: string;
  req: number;
  inTok: number;
  outTok: number;
  cache: number;
  growth: number;
  from?: number;
  to?: number;
  attribution?: string;
  retired?: boolean;
  env?: string;
}
const PLANS: Plan[] = [
  {
    team: "ai-platform",
    app: "app1301",
    name: "llm-gateway",
    channel: "bedrock",
    model: "claude-haiku-4.5",
    req: 9000,
    inTok: 900,
    outTok: 220,
    cache: 0.35,
    growth: 0.004,
  },
  {
    team: "ai-platform",
    app: "app1301",
    name: "llm-gateway",
    channel: "azure-openai",
    model: "gpt-4.1-mini",
    req: 7000,
    inTok: 800,
    outTok: 200,
    cache: 0.3,
    growth: 0.004,
  },
  {
    team: "ai-platform",
    app: "app1301",
    name: "llm-gateway",
    channel: "vertex",
    model: "gemini-2.5-flash",
    req: 6000,
    inTok: 850,
    outTok: 210,
    cache: 0.25,
    growth: 0.005,
  },
  {
    team: "ai-platform",
    app: "app1301",
    name: "llm-gateway",
    channel: "anthropic",
    model: "claude-sonnet-4.5",
    req: 1400,
    inTok: 1800,
    outTok: 500,
    cache: 0.4,
    growth: 0.003,
  },
  {
    team: "storefront",
    app: "app2101",
    name: "search",
    channel: "openai",
    model: "gpt-4.1-mini",
    req: 26000,
    inTok: 600,
    outTok: 90,
    cache: 0.5,
    growth: 0.004,
  },
  {
    team: "storefront",
    app: "app2101",
    name: "search",
    channel: "openai",
    model: "text-embedding-3-small",
    req: 90000,
    inTok: 220,
    outTok: 0,
    cache: 0,
    growth: 0.004,
  },
  {
    team: "storefront",
    app: "app2102",
    name: "fit-advisor",
    channel: "bedrock",
    model: "claude-sonnet-4.5",
    req: 2600,
    inTok: 1600,
    outTok: 380,
    cache: 0.3,
    growth: 0.003,
  },
  {
    team: "storefront",
    app: "app2102",
    name: "fit-advisor",
    channel: "anthropic",
    model: "claude-haiku-4.5",
    req: 5200,
    inTok: 1100,
    outTok: 260,
    cache: 0.3,
    growth: 0.003,
  },
  {
    team: "customer-care",
    app: "app2201",
    name: "care-bot",
    channel: "anthropic",
    model: "claude-sonnet-4.5",
    req: 4200,
    inTok: 2100,
    outTok: 420,
    cache: 0.45,
    growth: 0.002,
  },
  {
    team: "customer-care",
    app: "app2201",
    name: "care-bot",
    channel: "bedrock",
    model: "nova-lite",
    req: 3000,
    inTok: 700,
    outTok: 160,
    cache: 0,
    growth: 0.002,
    attribution: "team-scope",
    from: 60,
  },
  {
    team: "trend-studio",
    app: "app3101",
    name: "trend-radar",
    channel: "gemini",
    model: "gemini-2.5-pro",
    req: 500,
    inTok: 2600,
    outTok: 700,
    cache: 0.15,
    growth: 0.012,
  },
  {
    team: "trend-studio",
    app: "app3102",
    name: "sketch-gen",
    channel: "azure-openai",
    model: "gpt-4o",
    req: 1500,
    inTok: 1300,
    outTok: 400,
    cache: 0.2,
    growth: 0.002,
  },
  {
    team: "demand-planning",
    app: "app4101",
    name: "demand-ai",
    channel: "vertex",
    model: "gemini-2.5-pro",
    req: 900,
    inTok: 4200,
    outTok: 650,
    cache: 0,
    growth: 0.004,
  },
  {
    team: "demand-planning",
    app: "app4101",
    name: "demand-ai",
    channel: "bedrock",
    model: "nova-micro",
    req: 8000,
    inTok: 600,
    outTok: 120,
    cache: 0,
    growth: 0.004,
  },
  {
    team: "fulfillment",
    app: "app4201",
    name: "returns-ai",
    channel: "bedrock",
    model: "claude-haiku-4.5",
    req: 3400,
    inTok: 1000,
    outTok: 240,
    cache: 0.3,
    growth: 0.002,
  },
  {
    team: "store-ops",
    app: "app5101",
    name: "store-assist",
    channel: "openai",
    model: "gpt-5.5",
    req: 900,
    inTok: 900,
    outTok: 300,
    cache: 0.3,
    growth: 0.005,
    from: 30,
  },
  {
    team: "content-studio",
    app: "app6101",
    name: "copywriter",
    channel: "openai",
    model: "gpt-4o",
    req: 5200,
    inTok: 1200,
    outTok: 650,
    cache: 0.2,
    growth: 0.005,
    to: 120,
  },
  {
    team: "content-studio",
    app: "app6101",
    name: "copywriter",
    channel: "openai",
    model: "gpt-4.1-mini",
    req: 5200,
    inTok: 1200,
    outTok: 650,
    cache: 0.35,
    growth: 0.005,
    from: 120,
  },
  {
    team: "fpa",
    app: "app7101",
    name: "invoice-ai",
    channel: "anthropic",
    model: "claude-haiku-4.5",
    req: 1300,
    inTok: 2400,
    outTok: 320,
    cache: 0.5,
    growth: 0.002,
  },
  {
    team: "ai-platform",
    app: "app2001",
    name: "llm-gateway (retired key)",
    channel: "openai",
    model: "gpt-4o",
    req: 300,
    inTok: 900,
    outTok: 250,
    cache: 0,
    growth: 0,
    retired: true,
    env: "dev",
    from: 90,
  },
  {
    team: "",
    app: "",
    name: "",
    channel: "openai",
    model: "text-embedding-3-small",
    req: 40000,
    inTok: 300,
    outTok: 0,
    cache: 0,
    growth: 0.003,
    attribution: "unattributed",
  },
];

function rng(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const iso = (d: Date) => d.toISOString().slice(0, 10);
const monthOf = (d: string) => `${d.slice(0, 7)}-01`;
const prevMonth = (m: string) => {
  const d = new Date(`${m}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() - 1);
  return iso(d);
};

/** Month over month, the same way as gold/spend_monthly.sql. */
export function monthlyFrom(spend: readonly SpendRow[], usage: readonly UsageRow[]): MonthlyRow[] {
  type Acc = { row: SpendRow; usd: number; listUsd: number; billed: number; usageTokens: number };
  const key = (m: string, r: { channel: string; teamEnv: string; app: string; model: string }) =>
    `${m}|${r.channel}|${r.teamEnv}|${r.app}|${r.model}`;
  const acc = new Map<string, Acc>();
  for (const r of spend) {
    const k = key(r.month, r);
    const a = acc.get(k) ?? { row: r, usd: 0, listUsd: 0, billed: 0, usageTokens: 0 };
    a.usd += r.usd;
    a.listUsd += r.listUsd;
    a.billed += r.tokens;
    acc.set(k, a);
  }
  for (const u of usage) {
    const a = acc.get(key(u.month, u));
    if (a) a.usageTokens += u.input + u.cached + u.cacheWrite + u.output;
  }
  const tokens = (a: Acc) => (a.row.channel === "anthropic" ? a.usageTokens : a.billed);
  const months = [...new Set(spend.map((r) => r.month))].sort();
  const out: MonthlyRow[] = [];
  for (const m of months) {
    const p = prevMonth(m);
    const ids = new Set<string>();
    for (const k of acc.keys()) {
      const [km, ...rest] = k.split("|");
      if (km === m || km === p) ids.add(rest.join("|"));
    }
    for (const id of ids) {
      const c = acc.get(`${m}|${id}`);
      const q = acc.get(`${p}|${id}`);
      const ref = (c ?? q) as Acc;
      const s1 = c?.usd ?? 0,
        s0 = q?.usd ?? 0,
        t1 = c ? tokens(c) : 0,
        t0 = q ? tokens(q) : 0;
      const status = !q ? "new" : !c ? "stopped" : "continuing";
      const priced = status === "continuing" && t0 > 0 && t1 > 0;
      out.push({
        month: m,
        channel: ref.row.channel,
        channelType: ref.row.channelType,
        teamEnv: ref.row.teamEnv,
        team: ref.row.team,
        department: ref.row.department,
        costCenter: ref.row.costCenter,
        env: ref.row.env,
        app: ref.row.app,
        appName: ref.row.appName,
        model: ref.row.model,
        vendor: ref.row.vendor,
        family: ref.row.family,
        status,
        usd: s1,
        listUsd: c?.listUsd ?? 0,
        tokens: t1,
        prevUsd: s0,
        prevTokens: t0,
        volume: priced ? (t1 - t0) * (s0 / t0) : 0,
        price: priced ? t1 * (s1 / t1 - s0 / t0) : 0,
        fresh: status === "new" ? s1 : 0,
        stopped: status === "stopped" ? -s0 : 0,
        other: status === "continuing" && !priced ? s1 - s0 : 0,
      });
    }
  }
  return out;
}

export function sampleDataset(): Dataset {
  const rand = rng(1301);
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const team = new Map(TEAMS.map((t) => [t.slug, t]));
  const spend: SpendRow[] = [];
  const usage: UsageRow[] = [];
  const recon: ReconRow[] = [];

  for (let i = 0; i < DAYS; i++) {
    const date = new Date(today.getTime() - (DAYS - 1 - i) * 86_400_000);
    const d = iso(date);
    const month = monthOf(d);
    const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6 ? 0.55 : 1;
    for (const p of PLANS) {
      if ((p.from !== undefined && i < p.from) || (p.to !== undefined && i >= p.to)) continue;
      const t = team.get(p.team);
      const env = p.env ?? "prod";
      const requests = Math.round(p.req * (1 + p.growth) ** i * weekend * (0.85 + rand() * 0.3));
      const outTok = p.name === "care-bot" && i >= 150 ? p.outTok * 1.8 : p.outTok;
      const input = requests * p.inTok;
      const cached = input * p.cache;
      const output = requests * outTok;
      const [pin, pout] = PRICE[p.channel]?.[p.model] ?? [1, 1];
      const attribution = p.attribution ?? ATTRIBUTION[p.channel] ?? "unattributed";
      const teamEnv = t ? `${t.slug}--${env}` : "(none)";
      const org = {
        teamEnv,
        team: t?.slug ?? "(none)",
        department: t?.department ?? "(no owner)",
        costCenter: t?.costCenter ?? "(none)",
        env: t ? env : "(none)",
      };
      const cur = { curTeamEnv: org.teamEnv, curDepartment: org.department, curCostCenter: org.costCenter };
      const appName = attribution === "team-scope" ? "(team only)" : p.name || "(no app)";
      const base = {
        d,
        month,
        channel: p.channel,
        channelType: CLOUD.has(p.channel) ? "cloud" : "direct",
        ...org,
        ...cur,
        app: attribution === "team-scope" || !p.app ? "(no app)" : p.app,
        appName,
        model: p.model,
        vendor: VENDOR(p.model),
        family: FAMILY(p.model),
        attribution,
        retired: p.retired ?? false,
        unconverted: 0,
      };
      // Complimentary tokens on small OpenAI usage: billed 0, list price > 0 (as live OpenAI does).
      const free = p.channel === "openai" && p.name === "store-assist" ? 1 : 0;
      const parts: [string, number, number][] =
        p.channel === "anthropic"
          ? [["mixed", 0, ((input - cached) * pin + cached * pin * 0.1 + output * pout) / 1e6]]
          : [
              ["input", input - cached, ((input - cached) * pin) / 1e6],
              ["cached_input", cached, (cached * pin * 0.1) / 1e6],
              ["output", output, (output * pout) / 1e6],
            ];
      for (const [tokenType, tokens, list] of parts) {
        if (tokens <= 0 && list <= 0) continue;
        spend.push({ ...base, tokenType, tokens, usd: free ? list * 0.4 : list, listUsd: list });
      }
      if (p.channel === "openai" || p.channel === "anthropic") {
        usage.push({
          d,
          month,
          channel: p.channel,
          channelType: "direct",
          ...org,
          ...cur,
          app: base.app,
          appName,
          model: p.model,
          vendor: base.vendor,
          family: base.family,
          attribution,
          input: input - cached,
          cached,
          cacheWrite: p.channel === "anthropic" ? cached * 0.1 : 0,
          output,
          requests,
        });
        const isToday = i === DAYS - 1;
        const off = !isToday && (i === 133 || i === 171) && p.name === "search" ? 1.07 : 1;
        const metric = p.channel === "anthropic" ? "requests" : "tokens";
        const usageApi = metric === "requests" ? requests : input + output;
        recon.push({
          d,
          channel: p.channel,
          teamEnv,
          model: p.model,
          metric,
          usageApi,
          billing: usageApi * off,
          deltaPct: off - 1,
          status: isToday ? "provisional" : off === 1 ? "match" : "mismatch",
        });
      }
    }
  }

  const unitMap = new Map<
    string,
    UnitRow & { inUsd: number; inTok: number; outUsd: number; outTok: number }
  >();
  for (const r of spend) {
    const k = `${r.d}|${r.channel}|${r.model}`;
    const u = unitMap.get(k) ?? {
      d: r.d,
      month: r.month,
      channel: r.channel,
      channelType: r.channelType,
      model: r.model,
      vendor: r.vendor,
      family: r.family,
      usd: 0,
      listUsd: 0,
      tokens: 0,
      requests: 0,
      inputPerM: null,
      outputPerM: null,
      inUsd: 0,
      inTok: 0,
      outUsd: 0,
      outTok: 0,
    };
    u.usd += r.usd;
    u.listUsd += r.listUsd;
    if (r.channel !== "anthropic") u.tokens += r.tokens;
    if (r.tokenType === "input") {
      u.inUsd += r.usd;
      u.inTok += r.tokens;
    }
    if (r.tokenType === "output") {
      u.outUsd += r.usd;
      u.outTok += r.tokens;
    }
    unitMap.set(k, u);
  }
  for (const r of usage) {
    const u = unitMap.get(`${r.d}|${r.channel}|${r.model}`);
    if (!u) continue;
    u.requests += r.requests;
    if (r.channel === "anthropic") u.tokens += r.input + r.cached + r.cacheWrite + r.output;
  }
  const unit: UnitRow[] = [...unitMap.values()].map(({ inUsd, inTok, outUsd, outTok, ...u }) => ({
    ...u,
    inputPerM: inTok ? (inUsd / inTok) * 1e6 : null,
    outputPerM: outTok ? (outUsd / outTok) * 1e6 : null,
  }));

  const monthly = monthlyFrom(spend, usage);
  const budget: BudgetRow[] = [];
  const byMonth = new Map<string, number>();
  for (const r of spend)
    byMonth.set(`${r.month}|${r.teamEnv}`, (byMonth.get(`${r.month}|${r.teamEnv}`) ?? 0) + r.usd);
  const months = [...new Set(spend.map((r) => r.month))].sort();
  const thisMonth = monthOf(iso(today));
  for (const month of months) {
    const [y, m] = month.split("-").map(Number) as [number, number];
    const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const daysElapsed = month === thisMonth ? today.getUTCDate() : daysInMonth;
    for (const t of TEAMS) {
      const s = byMonth.get(`${month}|${t.slug}--prod`) ?? 0;
      budget.push({
        month,
        teamEnv: `${t.slug}--prod`,
        team: t.slug,
        department: t.department,
        costCenter: t.costCenter,
        env: "prod",
        budget: t.budget,
        spend: s,
        forecast: (s / daysElapsed) * daysInMonth,
        daysElapsed,
        daysInMonth,
      });
    }
  }

  const now = new Date().toISOString();
  const closedMonths = months.slice(0, -2); // the last two months haven't settled
  const closeAgg = new Map<string, CloseRow>();
  for (const r of spend) {
    if (!closedMonths.includes(r.month)) continue;
    const k = `${r.month}|${r.teamEnv}|${r.costCenter}|${r.channel}`;
    const c = closeAgg.get(k) ?? {
      month: r.month,
      closedAt: now,
      teamEnv: r.teamEnv,
      costCenter: r.costCenter,
      channel: r.channel,
      usd: 0,
    };
    c.usd += r.usd;
    closeAgg.set(k, c);
  }
  const closes = [...closeAgg.values()];
  const restated = closes.find((c) => c.channel === "bedrock" && c.teamEnv === "storefront--prod");
  const restatements: RestatementRow[] = restated
    ? [
        {
          detectedAt: now,
          month: restated.month,
          teamEnv: restated.teamEnv,
          costCenter: restated.costCenter,
          channel: restated.channel,
          closedUsd: restated.usd,
          currentUsd: restated.usd * 0.97,
          deltaUsd: -restated.usd * 0.03,
        },
      ]
    : [];

  const checks = [
    "enrichment_conservation",
    "silver_gold_conservation",
    "line_id_unique",
    "fx_coverage",
    "drivers_exact",
    "monthly_daily_conservation",
    "unmapped_models",
    "valid_values",
  ];
  const dq: DqRow[] = [
    ...checks.map((check) => ({
      check,
      scope: "cost_line",
      status: "pass" as const,
      observed: 0,
      expected: 1000,
      detail: "Great Expectations: 0 of 1000 unexpected",
      runAt: now,
    })),
    {
      check: "attribution_coverage",
      scope: "cost_line",
      status: "pass",
      observed: 0.04,
      expected: 0.1,
      detail: "4.0% of spend has no app",
      runAt: now,
    },
    {
      check: "reconciliation",
      scope: "recent",
      status: "warn",
      observed: 2,
      expected: 0,
      detail: "2 mismatches",
      runAt: now,
    },
  ];
  const health: HealthRow[] = [
    ...[
      "openai_costs",
      "openai_usage",
      "anthropic_cost",
      "anthropic_usage",
      "gcp_billing",
      "aws_cur",
      "azure_costs",
      "fx_rates",
    ].map((source) => ({
      source,
      kind: "data" as const,
      lastAt: now,
      ageHours: 0.6,
      slaHours: 26,
      status: "ok" as const,
    })),
    ...["openai", "anthropic", "gcp", "aws_cur", "azure", "fx", "medallion"].map((source) => ({
      source,
      kind: "collector" as const,
      lastAt: now,
      ageHours: 0.05,
      slaHours: 0.33,
      status: "ok" as const,
    })),
  ];
  return {
    source: "sample",
    loadedAt: now,
    spend,
    usage,
    unit,
    monthly,
    budget,
    recon,
    dq,
    health,
    closes,
    restatements,
  };
}
