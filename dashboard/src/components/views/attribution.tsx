"use client";

import { group, slice, sum } from "@/lib/cube";
import { ATTRIBUTION_LABEL, channelLabel, pct, usd } from "@/lib/format";
import { Card, ChartPicker, DataTable, Empty, Kpi, KpiRow, Td, Th } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart } from "../echart";
import { series, stackedOption } from "./common";

const METHOD = ATTRIBUTION_LABEL;
const COLORS: Record<string, string> = {
  "API key": "#0071E3",
  "Resource tag": "#30B0C7",
  "Resource name": "#A2845E",
  "Request label": "#34C759",
  "Principal tag": "#FFCC00",
  "App's own resource": "#32ADE6",
  "App project": "#FF6482",
  "Team only": "#FF9500",
  "No owner": "#D70015",
};

export function AttributionView({ data, filters, win, set }: ViewProps) {
  const spend = slice(data.spend, win, filters.dims);
  const total = sum(spend, (r) => r.usd);
  const owned = sum(
    spend.filter((r) => r.attribution !== "unattributed" && r.attribution !== "team-scope"),
    (r) => r.usd,
  );
  const s = series(
    spend,
    win,
    filters.grain,
    (r) => METHOD[r.attribution] ?? r.attribution,
    (r) => r.usd,
    12,
  );
  const kind = filters.charts["at-trend"] ?? "bar";
  const opt = stackedOption(s, usd, kind, COLORS);
  const byMethod = [
    ...group(spend, (r) => METHOD[r.attribution] ?? r.attribution, { usd: (r) => r.usd }).entries(),
  ].sort((a, b) => b[1].usd - a[1].usd);
  const gaps = [
    ...group(
      spend.filter((r) => r.attribution === "unattributed" || r.attribution === "team-scope"),
      (r) => `${r.teamEnv}|${r.channel}|${r.attribution}`,
      { usd: (r) => r.usd },
    ).entries(),
  ].sort((a, b) => b[1].usd - a[1].usd);

  return (
    <div className="grid gap-4">
      <KpiRow>
        <Kpi
          label="Attributed to an app"
          value={pct(total ? owned / total : null)}
          tone={total && owned / total < 0.9 ? "warn" : "good"}
        />
        <Kpi
          label="Team only"
          value={usd(
            sum(
              spend.filter((r) => r.attribution === "team-scope"),
              (r) => r.usd,
            ),
          )}
        />
        <Kpi
          label="No owner"
          value={usd(
            sum(
              spend.filter((r) => r.attribution === "unattributed"),
              (r) => r.usd,
            ),
          )}
          tone="bad"
        />
        <Kpi
          label="Attribution view"
          value={filters.attr === "asof" ? "As of usage day" : "Current org"}
          hint="toggle in the filter bar"
        />
      </KpiRow>
      <Card
        title="How spend is attributed"
        subtitle="The first rule that tied each line to an app: key, tag, label, the app's own resource, project, or only the team"
        id="at-trend"
        actions={<ChartPicker value={kind} onChange={(v) => set("chart-at-trend", v === "bar" ? null : v)} />}
      >
        {spend.length ? (
          <EChart
            option={opt}
            height={300}
            label="Spend by attribution method over time"
            onClick={(p) => {
              const label = kind === "pie" ? p.name : p.seriesName; // a donut's slice is its data item
              const m = Object.entries(METHOD).find(([, v]) => v === label)?.[0];
              if (m) set("attribution", m);
            }}
          />
        ) : (
          <Empty>No spend</Empty>
        )}
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title="By method" id="at-method">
          <DataTable>
            <thead>
              <tr>
                <Th>Method</Th>
                <Th right>Spend</Th>
                <Th right>Share</Th>
              </tr>
            </thead>
            <tbody>
              {byMethod.map(([m, v]) => (
                <tr key={m}>
                  <Td strong>{m}</Td>
                  <Td right>{usd(v.usd)}</Td>
                  <Td right>{pct(total ? v.usd / total : null)}</Td>
                </tr>
              ))}
            </tbody>
          </DataTable>
        </Card>
        <Card
          title="Spend waiting for an owner"
          subtitle="Team env and channel behind it, so someone can claim it"
          id="at-gaps"
        >
          <DataTable>
            <thead>
              <tr>
                <Th>Team env</Th>
                <Th>Channel</Th>
                <Th>Status</Th>
                <Th right>Spend</Th>
              </tr>
            </thead>
            <tbody>
              {gaps.map(([k, v]) => {
                const [te, ch = "", a = ""] = k.split("|");
                return (
                  <tr key={k}>
                    <Td strong>{te}</Td>
                    <Td>{channelLabel(ch)}</Td>
                    <Td>{METHOD[a]}</Td>
                    <Td right>{usd(v.usd)}</Td>
                  </tr>
                );
              })}
            </tbody>
          </DataTable>
          {gaps.length === 0 && <Empty>Every line is tied to an app</Empty>}
        </Card>
      </div>
    </div>
  );
}
