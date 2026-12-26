"use client";

import { change, group, slice, sum } from "@/lib/cube";
import { num, pct } from "@/lib/format";
import { Card, ChartPicker, ClickRow, Empty, Kpi, KpiRow, Td, Th, ThAction } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart } from "../echart";
import { series, stackedOption, tokensOf } from "./common";

const TOKEN_TYPE = {
  input: "Uncached input",
  cached_input: "Cached input",
  cache_write: "Cache write",
  output: "Output",
  other: "Other",
} as const;

export function UsageView({ data, filters, win, cmp, set, pick }: ViewProps) {
  const typesKind = filters.charts["us-types"] ?? "area";
  const reqKind = filters.charts["us-req"] ?? "bar";
  const usage = slice(data.usage, win, filters.dims);
  const usage0 = slice(data.usage, cmp, filters.dims);
  const spend = slice(data.spend, win, filters.dims);
  const spend0 = slice(data.spend, cmp, filters.dims);
  const tokens = tokensOf(spend, usage);
  const tokens0 = tokensOf(spend0, usage0);
  const requests = sum(usage, (r) => r.requests);
  const requests0 = sum(usage0, (r) => r.requests);
  const cached = sum(usage, (r) => r.cached);
  const input = sum(usage, (r) => r.input);

  // Tokens by type: billed token lines (cloud channels, OpenAI) + usage API for Claude.
  type T = { d: string; type: string; v: number };
  const typed: T[] = [
    ...spend
      .filter((r) => r.channel !== "anthropic")
      .map((r) => ({
        d: r.d,
        type: (TOKEN_TYPE as Record<string, string | undefined>)[r.tokenType] ?? r.tokenType,
        v: r.tokens,
      })),
    ...usage
      .filter((r) => r.channel === "anthropic")
      .flatMap((r) => [
        { d: r.d, type: TOKEN_TYPE.input, v: r.input },
        { d: r.d, type: TOKEN_TYPE.cached_input, v: r.cached },
        { d: r.d, type: TOKEN_TYPE.cache_write, v: r.cacheWrite },
        { d: r.d, type: TOKEN_TYPE.output, v: r.output },
      ]),
  ];
  const tokenSeries = series(
    typed,
    win,
    filters.grain,
    (r) => r.type,
    (r) => r.v,
    6,
  );
  const reqSeries = series(
    usage,
    win,
    filters.grain,
    (r) => r.appName,
    (r) => r.requests,
    8,
  );
  const apps = [
    ...group(usage, (r) => r.appName, {
      requests: (r) => r.requests,
      input: (r) => r.input,
      cached: (r) => r.cached,
      output: (r) => r.output,
      total: (r) => r.input + r.cached + r.cacheWrite + r.output,
    }).entries(),
  ].sort((a, b) => b[1].total - a[1].total);
  const appId = new Map(usage.map((r) => [r.appName, r.app]));

  return (
    <div className="grid gap-4">
      <KpiRow>
        <Kpi
          label="Tokens"
          value={num(tokens)}
          delta={change(tokens, tokens0)}
          info="Billed tokens, or the usage API's count where the bill has none (Claude)"
        />
        <Kpi
          label="Requests"
          value={num(requests)}
          delta={change(requests, requests0)}
          hint="OpenAI and Claude only"
        />
        <Kpi
          label="Tokens per request"
          value={
            requests ? num(sum(usage, (r) => r.input + r.cached + r.cacheWrite + r.output) / requests) : "—"
          }
        />
        <Kpi
          label="Cache hit rate"
          value={pct(input + cached ? cached / (input + cached) : null)}
          info="Cached input tokens as a share of all input tokens, from the usage APIs"
        />
      </KpiRow>
      <Card
        title="Tokens by type"
        id="us-types"
        actions={
          <ChartPicker value={typesKind} onChange={(v) => set("chart-us-types", v === "area" ? null : v)} />
        }
      >
        {typed.length ? (
          <EChart
            option={stackedOption(tokenSeries, num, typesKind)}
            height={300}
            label="Tokens by type over time"
          />
        ) : (
          <Empty>No token data</Empty>
        )}
      </Card>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card
          title="Requests by app"
          id="us-req"
          actions={
            <ChartPicker value={reqKind} onChange={(v) => set("chart-us-req", v === "bar" ? null : v)} />
          }
        >
          {usage.length ? (
            <EChart
              option={stackedOption(reqSeries, num, reqKind)}
              height={300}
              label="Requests by app over time"
            />
          ) : (
            <Empty>No request data</Empty>
          )}
        </Card>
        <Card title="Tokens per request by app" id="us-eff">
          <div
            // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrollable region must be keyboard-focusable (WCAG 2.1.1)
            tabIndex={0}
            className="max-h-[300px] overflow-auto rounded-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <table className="w-full">
              <thead className="sticky top-0 z-10 bg-card">
                <tr>
                  <Th>App</Th>
                  <Th right>Requests</Th>
                  <Th right>Tokens / request</Th>
                  <Th right>Output ÷ input</Th>
                  <Th right>Cache hit</Th>
                  <ThAction />
                </tr>
              </thead>
              <tbody>
                {apps.map(([a, v]) => (
                  <ClickRow
                    key={a}
                    onSelect={() => pick({ app: appId.get(a) ?? a })}
                    label={`Filter to ${a}`}
                  >
                    <Td strong>{a}</Td>
                    <Td right>{num(v.requests)}</Td>
                    <Td right>{v.requests ? num(v.total / v.requests) : "—"}</Td>
                    <Td right>{v.input + v.cached ? (v.output / (v.input + v.cached)).toFixed(2) : "—"}</Td>
                    <Td right>{pct(v.input + v.cached ? v.cached / (v.input + v.cached) : null, 0)}</Td>
                  </ClickRow>
                ))}
              </tbody>
            </table>
            {apps.length === 0 && <Empty>No usage data</Empty>}
          </div>
        </Card>
      </div>
    </div>
  );
}
