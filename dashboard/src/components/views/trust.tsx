"use client";

import { slice } from "@/lib/cube";
import { days } from "@/lib/filters";
import { ago, channelLabel, localTime, monthLabel, num, pct, signedPct, usd } from "@/lib/format";
import type { DqRow, ReconRow } from "@/lib/types";
import { useNow } from "@/lib/use-now";
import { Badge, Card, DataTable, Empty, Kpi, KpiRow, Td, Th } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart, STATUS } from "../echart";

const ORDER: ReconRow["status"][] = ["mismatch", "billing_only", "usage_only", "match", "provisional"];
const LABEL: Record<ReconRow["status"], string> = {
  mismatch: "Mismatch",
  billing_only: "Billing only",
  usage_only: "Usage only",
  match: "Match",
  provisional: "Provisional (today)",
};
const COLOR: Record<ReconRow["status"], string> = {
  mismatch: STATUS.bad,
  billing_only: STATUS.warn,
  usage_only: "#32ADE6",
  match: STATUS.good,
  provisional: "#D2D2D7",
};

const DQ_RANK = { fail: 0, warn: 1, pass: 2 } as const;
/** Trims float noise ("0.27345630000000004" → "0.2735") so details read as numbers. */
const tidy = (s: string) =>
  s.replace(/\d+\.\d{5,}(E-?\d+)?/gi, (n) => Number(Number(n).toPrecision(4)).toString());

/** One row per check: the worst scope's status and detail, with how many scopes ran. */
function summariseChecks(rows: DqRow[]) {
  const out = new Map<string, { check: string; scopes: number; status: DqRow["status"]; detail: string }>();
  for (const r of rows) {
    const cur = out.get(r.check);
    const worse = !cur || DQ_RANK[r.status] < DQ_RANK[cur.status];
    out.set(r.check, {
      check: r.check,
      scopes: (cur?.scopes ?? 0) + 1,
      status: worse ? r.status : (cur?.status ?? r.status),
      detail: worse ? tidy(r.detail) : (cur?.detail ?? ""),
    });
  }
  return [...out.values()].sort(
    (a, b) => DQ_RANK[a.status] - DQ_RANK[b.status] || a.check.localeCompare(b.check),
  );
}

export function TrustView({ data, filters, win }: ViewProps) {
  const recon = slice(data.recon, win, filters.dims);
  const settled = recon.filter((r) => r.status !== "provisional");
  const matched = settled.filter((r) => r.status === "match").length;
  const x = days(win);
  const channels = [...new Set(recon.map((r) => r.channel))].sort();
  const worst = new Map<string, ReconRow["status"]>();
  for (const r of recon) {
    const k = `${r.d}|${r.channel}`;
    const cur = worst.get(k);
    if (!cur || ORDER.indexOf(r.status) < ORDER.indexOf(cur)) worst.set(k, r.status);
  }
  const calendar = {
    tooltip: {
      formatter: (p: { data: [number, number, number] }) =>
        `${x[p.data[0]]} · ${channelLabel(channels[p.data[1]] ?? "")}<br/><b>${LABEL[ORDER[p.data[2]] as ReconRow["status"]]}</b>`,
    },
    grid: { left: 8, right: 8, top: 8, bottom: 40, containLabel: true },
    xAxis: { type: "category", data: x },
    yAxis: { type: "category", data: channels.map(channelLabel) },
    visualMap: {
      type: "piecewise",
      orient: "horizontal",
      left: "center",
      bottom: 0,
      pieces: ORDER.map((s, i) => ({ value: i, label: LABEL[s], color: COLOR[s] })),
    },
    series: [
      {
        type: "heatmap",
        itemStyle: { borderColor: "#fff", borderWidth: 2 },
        data: [...worst.entries()].map(([k, s]) => {
          const [d, c] = k.split("|");
          return [x.indexOf(d ?? ""), channels.indexOf(c ?? ""), ORDER.indexOf(s)];
        }),
      },
    ],
  };
  const issues = settled
    .filter((r) => r.status !== "match")
    .sort((a, b) => Math.abs(b.deltaPct ?? 1) - Math.abs(a.deltaPct ?? 1));
  const failing = data.dq.filter((c) => c.status === "fail");
  const checks = summariseChecks(data.dq);
  const now = useNow();

  return (
    <div className="grid gap-4">
      <KpiRow>
        <Kpi
          label="Reconciled days"
          info="Settled days where each vendor's usage API and billing API agree within 2%"
          value={pct(settled.length ? matched / settled.length : null)}
          tone={matched === settled.length ? "good" : "warn"}
          hint={`${matched} of ${settled.length} settled checks`}
        />
        <Kpi
          label="Data-quality checks"
          value={failing.length ? `${failing.length} failing` : "All pass"}
          tone={failing.length ? "bad" : "good"}
          hint={
            now ? (
              `Latest run ${ago(data.dq[0]?.runAt ?? null, now)}`
            ) : (
              <span className="invisible">Latest run 00m ago</span>
            )
          }
        />
        <Kpi
          label="Stale sources"
          value={String(data.health.filter((h) => h.status === "stale").length)}
          tone={data.health.some((h) => h.status === "stale") ? "warn" : "good"}
          hint={`${data.health.length} sources and collectors`}
        />
        <Kpi
          label="Restatements"
          value={String(data.restatements.length)}
          tone={data.restatements.length ? "warn" : "good"}
        />
      </KpiRow>
      <Card title="Reconciliation" id="tr-recon">
        {recon.length ? (
          <EChart
            option={calendar}
            height={Math.max(160, channels.length * 44 + 70)}
            label="Reconciliation status by day and channel"
          />
        ) : (
          <Empty>No reconciliation data</Empty>
        )}
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title="Data-quality checks" id="tr-dq">
          <DataTable>
            <thead>
              <tr>
                <Th>Check</Th>
                <Th right>Scopes</Th>
                <Th>Status</Th>
                <Th>Detail</Th>
              </tr>
            </thead>
            <tbody>
              {checks.map((c) => (
                <tr key={c.check}>
                  <Td strong>{c.check}</Td>
                  <Td right>{c.scopes}</Td>
                  <Td>
                    {c.status === "pass" ? (
                      <span className="text-muted-foreground">pass</span>
                    ) : (
                      <Badge tone={c.status === "warn" ? "warn" : "bad"}>{c.status}</Badge>
                    )}
                  </Td>
                  <td
                    className="max-w-72 truncate border-b border-border py-1.5 pl-4 text-[13px] text-muted-foreground"
                    title={c.detail}
                  >
                    {c.detail || "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          {data.dq.length === 0 && <Empty>No checks yet</Empty>}
        </Card>
        <Card title="Source health" id="tr-health">
          <DataTable>
            <thead>
              <tr>
                <Th>Source</Th>
                <Th>Kind</Th>
                <Th right>Age</Th>
                <Th right>SLA</Th>
                <Th>Status</Th>
              </tr>
            </thead>
            <tbody>
              {data.health.map((h) => (
                <tr key={`${h.kind}-${h.source}`}>
                  <Td strong>{h.source}</Td>
                  <Td>{h.kind}</Td>
                  <Td right>
                    {!h.lastAt ? (
                      "never"
                    ) : now ? (
                      <span title={localTime(h.lastAt)}>{ago(h.lastAt, now)}</span>
                    ) : (
                      <span className="invisible">00m ago</span>
                    )}
                  </Td>
                  <Td right>
                    {h.slaHours >= 1 ? `${num(h.slaHours)} h` : `${Math.round(h.slaHours * 60)} min`}
                  </Td>
                  <Td>
                    {h.status === "ok" ? (
                      <span className="text-muted-foreground">ok</span>
                    ) : (
                      <Badge tone="warn">{h.status}</Badge>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </Card>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title="Mismatched days" id="tr-issues">
          <div
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1)
            tabIndex={0}
            className="max-h-80 overflow-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full">
              <thead className="sticky top-0 z-10 bg-card">
                <tr>
                  <Th>Day</Th>
                  <Th>Channel · model</Th>
                  <Th right>Usage</Th>
                  <Th right>Billing</Th>
                  <Th right>Δ</Th>
                </tr>
              </thead>
              <tbody>
                {issues.slice(0, 50).map((r) => (
                  <tr key={`${r.d}|${r.channel}|${r.teamEnv}|${r.model}`}>
                    <Td>{r.d}</Td>
                    <Td>
                      {channelLabel(r.channel)} · {r.model}
                    </Td>
                    <Td right>{num(r.usageApi)}</Td>
                    <Td right>{num(r.billing)}</Td>
                    <Td right>{signedPct(r.deltaPct)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
            {issues.length === 0 && <Empty>Every settled day reconciles</Empty>}
          </div>
        </Card>
        <Card title="Month close and restatements" id="tr-close">
          <p className="mb-2 text-[13px] text-muted-foreground">
            {closedLine(data.closes.map((c) => c.month))}
          </p>
          <DataTable>
            <thead>
              <tr>
                <Th>Month</Th>
                <Th>Team env · channel</Th>
                <Th right>Reported</Th>
                <Th right>Now</Th>
                <Th right>Δ</Th>
              </tr>
            </thead>
            <tbody>
              {data.restatements.map((r) => (
                <tr key={`${r.month}|${r.teamEnv}|${r.channel}|${r.detectedAt}`}>
                  <Td>{monthLabel(r.month)}</Td>
                  <Td>
                    {r.teamEnv} · {channelLabel(r.channel)}
                  </Td>
                  <Td right>{usd(r.closedUsd)}</Td>
                  <Td right>{usd(r.currentUsd)}</Td>
                  <Td right>
                    <span className={r.deltaUsd < 0 ? "text-good" : "text-bad"}>{usd(r.deltaUsd)}</span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
          {data.restatements.length === 0 && <Empty>No closed month has changed</Empty>}
        </Card>
      </div>
    </div>
  );
}

/** "23 months closed, Jan 2025 to Nov 2026": the closed months as one line, not a list of each. */
function closedLine(months: string[]): string {
  const ms = [...new Set(months)].sort();
  if (!ms.length) return "No month closed yet";
  const first = monthLabel(ms[0] as string);
  const last = monthLabel(ms.at(-1) as string);
  return ms.length === 1 ? `1 month closed, ${first}` : `${ms.length} months closed, ${first} to ${last}`;
}
