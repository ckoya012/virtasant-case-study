"use client"

import { group, slice, sum } from "@/lib/cube"
import { ATTRIBUTION_LABEL, channelLabel, pct, usd } from "@/lib/format"
import {
  Brand,
  Card,
  ChartPicker,
  ClickRow,
  DataTable,
  Empty,
  Kpi,
  KpiRow,
  Td,
  Th,
  ThAction,
} from "../blocks"
import type { ViewProps } from "../dashboard"
import { EChart, INK, STATUS } from "../echart"
import { series, stackedOption } from "./common"

const METHOD = ATTRIBUTION_LABEL
/** The methods that name an app take series colours; the two gaps take the colours that mean trouble. */
const COLORS: Record<string, string> = {
  "API key": INK,
  "App's own resource": "#2F659F",
  "App project": "#DD8290",
  "Resource tag": "#76802F",
  "Request label": "#6399DE",
  "Principal tag": "#008773",
  "Resource name": "#8A2346",
  "Team only": STATUS.warn,
  "No owner": STATUS.bad,
}

export function AttributionView({ data, filters, win, set, pick }: ViewProps) {
  const spend = slice(data.spend, win, filters.dims)
  const total = sum(spend, (r) => r.usd)
  const owned = sum(
    spend.filter((r) => r.attribution !== "unattributed" && r.attribution !== "team-scope"),
    (r) => r.usd,
  )
  const s = series(
    spend,
    win,
    filters.grain,
    (r) => METHOD[r.attribution] ?? r.attribution,
    (r) => r.usd,
    12,
  )
  const kind = filters.charts["at-trend"] ?? "bar"
  const opt = stackedOption(s, usd, kind, COLORS)
  const unowned = sum(
    spend.filter((r) => r.attribution === "unattributed"),
    (r) => r.usd,
  )
  const methodKey = new Map(Object.entries(METHOD).map(([k, v]) => [v, k]))
  const byMethod = [
    ...group(spend, (r) => METHOD[r.attribution] ?? r.attribution, { usd: (r) => r.usd }).entries(),
  ].sort((a, b) => b[1].usd - a[1].usd)
  const gaps = [
    ...group(
      spend.filter((r) => r.attribution === "unattributed" || r.attribution === "team-scope"),
      (r) => `${r.teamEnv}|${r.channel}|${r.attribution}`,
      { usd: (r) => r.usd },
    ).entries(),
  ].sort((a, b) => b[1].usd - a[1].usd)

  return (
    <div className="view">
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
        <Kpi label="No owner" value={usd(unowned)} tone={unowned >= 0.005 ? "bad" : "neutral"} />
      </KpiRow>
      <Card
        title="Attribution over time"
        id="at-trend"
        actions={
          <ChartPicker
            value={kind}
            onChange={(v) => set("chart-at-trend", v === "bar" ? null : v)}
          />
        }
      >
        {spend.length ? (
          <EChart
            option={opt}
            height={300}
            label="Spend by attribution method over time"
            onClick={(p) => {
              const label = kind === "pie" ? p.name : p.seriesName // a donut's slice is its data item
              const m = Object.entries(METHOD).find(([, v]) => v === label)?.[0]
              if (m) pick({ attribution: m })
            }}
          />
        ) : (
          <Empty>No spend</Empty>
        )}
      </Card>
      <div className="view-pair xl:grid-cols-2">
        <Card title="Spend by method" id="at-method">
          <DataTable>
            <thead>
              <tr>
                <Th>Method</Th>
                <Th right>Spend</Th>
                <Th right>Share</Th>
                <ThAction />
              </tr>
            </thead>
            <tbody>
              {byMethod.map(([m, v]) => (
                <ClickRow
                  key={m}
                  onSelect={() => pick({ attribution: methodKey.get(m) ?? m })}
                  label={`Filter to ${m}`}
                >
                  <Td strong>{m}</Td>
                  <Td right>{usd(v.usd)}</Td>
                  <Td right>{pct(total ? v.usd / total : null)}</Td>
                </ClickRow>
              ))}
            </tbody>
          </DataTable>
        </Card>
        <Card title="Unowned spend" id="at-gaps">
          <DataTable>
            <thead>
              <tr>
                <Th>Team env</Th>
                <Th>Channel</Th>
                <Th>Status</Th>
                <Th right>Spend</Th>
                <ThAction />
              </tr>
            </thead>
            <tbody>
              {gaps.map(([k, v]) => {
                const [te, ch = "", a = ""] = k.split("|")
                return (
                  <ClickRow
                    key={k}
                    onSelect={() =>
                      pick({ teamEnv: te || null, channel: ch || null, attribution: a || null })
                    }
                    label={`Filter to ${te} on ${channelLabel(ch)}`}
                  >
                    <Td strong>{te}</Td>
                    <Td>
                      <Brand name={ch}>{channelLabel(ch)}</Brand>
                    </Td>
                    <Td>{METHOD[a]}</Td>
                    <Td right>{usd(v.usd)}</Td>
                  </ClickRow>
                )
              })}
            </tbody>
          </DataTable>
          {gaps.length === 0 && <Empty>Every line is tied to an app</Empty>}
        </Card>
      </div>
    </div>
  )
}
