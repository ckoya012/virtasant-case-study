"use client";

import { ChevronRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { slice } from "@/lib/cube";
import { channelLabel, num, pct, perM, usd } from "@/lib/format";
import { Card, Empty, Segmented } from "../blocks";
import type { ViewProps } from "../dashboard";
import { EChart, PALETTE, VENDOR_COLOR } from "../echart";
import { prices, savings } from "./common";

export function ChannelsView({ data, filters, win, set, pick }: ViewProps) {
  const basis = useSearchParams().get("basis") === "list" ? "list" : "billed";
  const unit = slice(data.unit, win, filters.dims);
  const orgFiltered = (["department", "team", "costCenter", "app", "env", "attribution"] as const).some(
    (d) => filters.dims[d]?.length,
  );
  const priced = prices(unit, basis === "list");
  const models = [...new Set(priced.map((p) => p.model))].sort(
    (a, b) =>
      priced.filter((p) => p.model === b).reduce((s, p) => s + p.usd, 0) -
      priced.filter((p) => p.model === a).reduce((s, p) => s + p.usd, 0),
  );
  const channels = [...new Set(priced.map((p) => p.channel))].sort();
  const max = Math.max(0.01, ...priced.map((p) => p.perM ?? 0));
  const heat = {
    tooltip: {
      formatter: (p: { data: [number, number, number] }) => {
        const c = priced.find((x) => x.channel === channels[p.data[0]] && x.model === models[p.data[1]]);
        return c
          ? `<b>${c.model}</b> via ${channelLabel(c.channel)}<br/>${perM(c.perM)} per 1M tokens<br/>${num(c.tokens)} tokens · ${usd(c.usd)}`
          : "";
      },
    },
    grid: { left: 8, right: 8, top: 8, bottom: 72, containLabel: true },
    xAxis: { type: "category", data: channels.map(channelLabel), axisLabel: { interval: 0 } },
    yAxis: { type: "category", data: models },
    visualMap: {
      dimension: 2,
      min: 0,
      max,
      calculable: true,
      orient: "horizontal",
      left: "center",
      bottom: 0,
      itemHeight: 160,
      inRange: { color: ["#EAF3FD", "#9CC9F5", "#0071E3", "#004A99"] },
      formatter: (v: number) => perM(v),
    },
    series: [
      {
        type: "heatmap",
        data: priced.map((p) => [channels.indexOf(p.channel), models.indexOf(p.model), p.perM]),
        label: {
          show: true,
          formatter: (p: { data: [number, number, number] }) => perM(p.data[2]),
          fontSize: 11,
        },
        itemStyle: { borderColor: "#fff", borderWidth: 2 },
      },
    ],
  };
  const multi = models.filter((m) => priced.filter((p) => p.model === m).length > 1);
  const compare = {
    tooltip: {
      trigger: "axis",
      axisPointer: { type: "shadow" },
      valueFormatter: (v: number | null) => perM(v),
    },
    legend: { top: 0 },
    grid: { left: 8, right: 8, top: 32, bottom: 8, containLabel: true },
    xAxis: { type: "category", data: multi, axisLabel: { interval: 0 } },
    yAxis: { type: "value", axisLabel: { formatter: (v: number) => perM(v) } },
    series: channels.map((c, i) => ({
      name: channelLabel(c),
      type: "bar",
      barMaxWidth: 24,
      color: PALETTE[i % PALETTE.length],
      data: multi.map((m) => priced.find((p) => p.model === m && p.channel === c)?.perM ?? null),
    })),
  };
  const save = savings(priced);
  const scatterData = unit.filter((r) => r.inputPerM && r.outputPerM);
  const byPair = new Map<string, { input: number; output: number; usd: number; vendor: string }>();
  for (const r of scatterData) {
    const k = `${r.model} · ${channelLabel(r.channel)}`;
    const a = byPair.get(k) ?? { input: 0, output: 0, usd: 0, vendor: r.vendor };
    a.input = r.inputPerM ?? a.input;
    a.output = r.outputPerM ?? a.output;
    a.usd += r.usd;
    byPair.set(k, a);
  }
  const maxUsd = Math.max(1e-9, ...[...byPair.values()].map((v) => v.usd));
  const scatter = {
    tooltip: {
      formatter: (p: { data: { name: string; value: number[] } }) =>
        `<b>${p.data.name}</b><br/>input ${perM(p.data.value[0])} · output ${perM(p.data.value[1])}<br/>${usd(p.data.value[2])}`,
    },
    grid: { left: 8, right: 24, top: 32, bottom: 28, containLabel: true },
    xAxis: {
      type: "log",
      name: "input $/1M",
      nameLocation: "middle",
      nameGap: 24,
      axisLabel: { formatter: (v: number) => perM(v) },
    },
    yAxis: { type: "log", name: "output $/1M", axisLabel: { formatter: (v: number) => perM(v) } },
    series: [
      {
        type: "scatter",
        symbolSize: (v: number[]) => 8 + 32 * Math.sqrt((v[2] ?? 0) / maxUsd),
        // Pricey models cluster, so a label shows only for the hovered bubble.
        label: { show: false },
        emphasis: {
          focus: "self",
          label: {
            show: true,
            position: "top",
            formatter: (p: { data: { name: string } }) => p.data.name,
            fontSize: 11,
            color: "#1D1D1F",
          },
        },
        data: [...byPair.entries()].map(([name, v]) => ({
          name,
          value: [v.input, v.output, v.usd],
          itemStyle: { color: VENDOR_COLOR[v.vendor] ?? "#8E8E93", opacity: 0.85 },
        })),
      },
    ],
  };

  return (
    <div className="grid gap-4">
      {orgFiltered && (
        <p role="note" className="rounded-md border border-warn/25 bg-warn-bg p-3 text-sm text-warn">
          Prices are per channel and model across all teams: team, app and attribution filters don't narrow
          this view.
        </p>
      )}
      <div className="flex justify-end">
        <Segmented<"billed" | "list">
          label="Price basis"
          value={basis}
          options={{ billed: "Billed price", list: "List price" }}
          onChange={(v) => set("basis", v === "billed" ? null : v)}
        />
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-5">
        <Card
          className="xl:col-span-3"
          title={`Price per 1M tokens${basis === "list" ? " (list)" : ""}`}
          id="ch-heat"
        >
          {priced.length ? (
            <EChart
              option={heat}
              height={Math.max(260, models.length * 34 + 90)}
              label="Price per million tokens by model and channel"
              onClick={(p) => p.name && pick({ model: p.name })}
            />
          ) : (
            <Empty>No priced usage</Empty>
          )}
        </Card>
        <Card className="xl:col-span-2" title="Cheapest channel per model" id="ch-save">
          {save.length === 0 && <Empty>No model is bought through more than one channel</Empty>}
          <ul className="-mx-2 divide-y divide-border/60">
            {save.map((s) => (
              <li key={s.model}>
                {/* The whole row opens the model: filter the dashboard to it. */}
                <button
                  type="button"
                  onClick={() => pick({ model: s.model })}
                  className="group/row flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left outline-none hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-foreground">{s.model}</span>
                    <span className="block text-xs text-muted-foreground">
                      {channelLabel(s.best.channel)} {perM(s.best.perM)} · {channelLabel(s.worst.channel)}{" "}
                      {perM(s.worst.perM)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-[13px] tabular-nums">
                    {s.save > 0 ? (
                      <>
                        <span className="font-medium text-good">Save {usd(s.save)}</span>
                        <span className="block text-xs text-muted-foreground">
                          {pct(s.spent ? s.save / s.spent : 0)} of spend
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Already cheapest</span>
                    )}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground/60 group-hover/row:text-foreground"
                    aria-hidden
                  />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <Card title="Price by channel" id="ch-cmp">
          {multi.length ? (
            <EChart option={compare} height={300} label="Price of the same model on each channel" />
          ) : (
            <Empty>No model is bought through more than one channel</Empty>
          )}
        </Card>
        <Card
          title="Input vs output price"
          subtitle="Log scales · size = spend · colour = vendor"
          id="ch-scatter"
        >
          {byPair.size ? (
            <EChart option={scatter} height={300} label="Input against output price per model and channel" />
          ) : (
            <Empty>No split input/output pricing</Empty>
          )}
        </Card>
      </div>
    </div>
  );
}
