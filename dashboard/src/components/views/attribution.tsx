"use client";

import { group, slice, sum } from "@/lib/cube";
import { channelLabel, pct, usd } from "@/lib/format";
import type { ViewProps } from "../dashboard";
import { EChart } from "../echart";
import { Card, Empty, Kpi, Td, Th } from "../ui";
import { series, stackedOption } from "./common";

const METHOD: Record<string, string> = {
  "api-key": "API key",
  "resource-tag": "Resource tag",
  "resource-name": "Resource name",
  "request-label": "Request label",
  "principal-tag": "Principal tag",
  "resource-id": "App's own resource",
  "app-project": "App project",
  "team-scope": "Team only",
  unattributed: "No owner",
};
const COLORS: Record<string, string> = {
  "API key": "#4E79A7",
  "Resource tag": "#76B7B2",
  "Resource name": "#9C755F",
  "Request label": "#59A14F",
  "Principal tag": "#EDC948",
  "App's own resource": "#B07AA1",
  "App project": "#FF9DA7",
  "Team only": "#F28E2B",
  "No owner": "#C62828",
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
  const opt = stackedOption(s);
  for (const sr of opt.series as { name: string; color: string }[]) sr.color = COLORS[sr.name] ?? sr.color;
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
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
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
      </div>
      <Card
        title="How spend is attributed"
        subtitle="The first rule that tied each line to an app: key, tag, label, the app's own resource, project, or only the team"
        id="at-trend"
      >
        {spend.length ? (
          <EChart
            option={opt}
            height={300}
            label="Spend by attribution method over time"
            onClick={(p) => {
              const m = Object.entries(METHOD).find(([, v]) => v === p.seriesName)?.[0];
              if (m) set("attribution", m);
            }}
          />
        ) : (
          <Empty>No spend</Empty>
        )}
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="By method" id="at-method">
          <table className="w-full">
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
          </table>
        </Card>
        <Card
          title="Spend waiting for an owner"
          subtitle="Team env and channel behind it, so someone can claim it"
          id="at-gaps"
        >
          <table className="w-full">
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
          </table>
          {gaps.length === 0 && <Empty>Every line is tied to an app</Empty>}
        </Card>
      </div>
    </div>
  );
}
