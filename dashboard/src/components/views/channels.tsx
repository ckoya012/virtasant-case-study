"use client";

import { ChevronRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { logoHtml, vendorLabel } from "@/lib/brands";
import { slice } from "@/lib/cube";
import { channelLabel, num, pct, perM, usd, usdTick } from "@/lib/format";
import { Brand, Card, Empty, Segmented } from "../blocks";
import type { ViewProps } from "../dashboard";
import { CHANNEL_COLOR, EChart, INK, OTHER, RAMP, SURFACE, VENDOR_COLOR } from "../echart";
import { prices, savings } from "./common";

export function ChannelsView({ data, filters, win, set, pick }: ViewProps) {
  const wanted = useSearchParams().get("basis") === "list" ? "list" : "billed";
  const unit = slice(data.unit, win, filters.dims);
  const orgFiltered = (["department", "team", "costCenter", "app", "env", "attribution"] as const).some(
    (d) => filters.dims[d]?.length,
  );
  // Billed is below list only where a discount, commitment or credit applied. With none in the
  // slice the basis toggle would change nothing, so it is hidden (and billed is shown).
  const billed = unit.reduce((s, r) => s + r.usd, 0);
  const discount = unit.reduce((s, r) => s + r.listUsd, 0) - billed;
  const sameBasis = Math.abs(discount) < Math.max(0.01, billed * 0.0005);
  const basis = sameBasis ? "billed" : wanted;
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
      confine: true,
      formatter: (p: { data: [number, number, number] }) => {
        const c = priced.find((x) => x.channel === channels[p.data[0]] && x.model === models[p.data[1]]);
        return c
          ? `<b>${c.model}</b> via ${logoHtml(c.channel)}${channelLabel(c.channel)}<br/>${perM(c.perM)} per 1M tokens<br/>${num(c.tokens)} tokens · ${usd(c.usd)}`
          : "";
      },
    },
    grid: { left: 0, right: 0, top: 0, bottom: 48, containLabel: true },
    // Read like a table: channels across the top, the model with the most spend first.
    xAxis: {
      type: "category",
      position: "top",
      data: channels.map(channelLabel),
      axisLine: { show: false },
      axisLabel: { interval: 0, hideOverlap: false, width: 62, overflow: "break", color: INK },
    },
    yAxis: { type: "category", inverse: true, data: models, axisLine: { show: false } },
    visualMap: {
      dimension: 2,
      min: 0,
      max,
      calculable: true,
      orient: "horizontal",
      left: 0,
      bottom: 0,
      itemHeight: 160,
      itemWidth: 10,
      inRange: { color: RAMP },
      formatter: (v: number) => perM(v),
    },
    series: [
      {
        type: "heatmap",
        data: priced.map((p) => [channels.indexOf(p.channel), models.indexOf(p.model), p.perM]),
        label: {
          show: true,
          formatter: (p: { data: [number, number, number] }) => perM(p.data[2]),
          fontSize: 12,
        },
        itemStyle: { borderColor: SURFACE, borderWidth: 2, borderRadius: 4 },
      },
    ],
  };
  const multi = models.filter((m) => priced.filter((p) => p.model === m).length > 1);
  const compared = channels.filter((c) => priced.some((p) => p.channel === c && multi.includes(p.model)));
  const compare = {
    tooltip: {
      confine: true,
      trigger: "axis",
      axisPointer: { type: "shadow" },
      valueFormatter: (v: number | null) => perM(v),
    },
    legend: { top: 0 },
    grid: { left: 0, right: 0, top: 32, bottom: 0, containLabel: true },
    xAxis: {
      type: "category",
      data: multi,
      axisLabel: {
        interval: 0,
        hideOverlap: false,
        // A long name takes two lines, broken at its last hyphen.
        formatter: (v: string) => (v.length > 16 ? v.replace(/-(?=[^-]*$)/, "-\n") : v),
      },
    },
    yAxis: { type: "value", axisLabel: { formatter: usdTick } },
    // Only the channels these models are sold on: an absent one would leave a gap in every group.
    series: compared.map((c) => ({
      name: channelLabel(c),
      type: "bar",
      barMaxWidth: 24,
      color: CHANNEL_COLOR[c] ?? OTHER,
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
  const vendors = [...new Set([...byPair.values()].map((v) => v.vendor))].sort();
  const scatter = {
    tooltip: {
      formatter: (p: { data: { name: string; value: number[] } }) =>
        `<b>${p.data.name}</b><br/>input ${perM(p.data.value[0])} · output ${perM(p.data.value[1])}<br/>${usd(p.data.value[2])}`,
    },
    legend: { top: 0 },
    grid: { left: 0, right: 16, top: 32, bottom: 24, containLabel: true },
    xAxis: {
      type: "log",
      name: "Input price",
      nameLocation: "middle",
      nameGap: 28,
      axisLabel: { formatter: usdTick },
    },
    yAxis: {
      type: "log",
      name: "Output price",
      nameTextStyle: { align: "left" },
      axisLabel: { formatter: usdTick },
    },
    series: vendors.map((vendor) => ({
      name: vendorLabel(vendor),
      type: "scatter",
      color: VENDOR_COLOR[vendor] ?? OTHER,
      itemStyle: { opacity: 0.85, borderColor: SURFACE, borderWidth: 1.5 },
      symbolSize: (v: number[]) => 10 + 34 * Math.sqrt((v[2] ?? 0) / maxUsd),
      // Pricey models cluster, so a label shows only for the hovered bubble.
      label: { show: false },
      emphasis: {
        focus: "self",
        label: {
          show: true,
          position: "top",
          formatter: (p: { data: { name: string } }) => p.data.name,
          fontSize: 12,
          color: INK,
        },
      },
      data: [...byPair.entries()]
        .filter(([, v]) => v.vendor === vendor)
        .map(([name, v]) => ({ name, value: [v.input, v.output, v.usd] })),
    })),
  };

  return (
    <div className="view">
      {orgFiltered && (
        <p role="note" className="rounded-lg bg-warn-bg px-4 py-3 text-[14px] text-warn">
          Prices are per channel and model across all teams: team, app and attribution filters don't narrow
          this view.
        </p>
      )}
      {/* Only when there's a difference to show: in this data billed usually equals list. */}
      {!sameBasis && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Segmented<"billed" | "list">
            label="Price basis"
            value={basis}
            options={{ billed: "Billed price", list: "List price" }}
            onChange={(v) => set("basis", v === "billed" ? null : v)}
          />
          <p className="text-[13px] text-muted-foreground">
            Discounts and credits: {usd(discount)} below list in this range.
          </p>
        </div>
      )}
      <div className="view-pair xl:grid-cols-5">
        <Card
          className="xl:col-span-3"
          title={`Price per 1M tokens${basis === "list" ? " (list)" : ""}`}
          id="ch-heat"
        >
          {priced.length ? (
            <EChart
              option={heat}
              height={Math.max(260, models.length * 36 + 100)}
              minWidth={140 + channels.length * 64}
              label="Price per million tokens by model and channel"
              onClick={(p) => {
                // A heatmap cell is named after its column: its model is the row it sits in.
                const model = models[(p.value as number[] | undefined)?.[1] ?? -1];
                if (model) pick({ model });
              }}
            />
          ) : (
            <Empty>No priced usage</Empty>
          )}
        </Card>
        <Card className="xl:col-span-2" title="Cheapest channel per model" id="ch-save">
          {save.length === 0 && <Empty>No model is bought through more than one channel</Empty>}
          <ul className="-mx-3">
            {save.map((s) => (
              <li key={s.model}>
                {/* The whole row opens the model: filter the dashboard to it. */}
                <button
                  type="button"
                  onClick={() => pick({ model: s.model })}
                  className="group/row flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-[14px] outline-none hover:bg-secondary/50 focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{s.model}</span>
                    <span className="block text-[13px] text-muted-foreground">
                      <Brand name={s.best.channel} size={13}>
                        {channelLabel(s.best.channel)} {perM(s.best.perM)}
                      </Brand>{" "}
                      ·{" "}
                      <Brand name={s.worst.channel} size={13}>
                        {channelLabel(s.worst.channel)} {perM(s.worst.perM)}
                      </Brand>
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    {s.save > 0 ? (
                      <>
                        <span className="font-semibold text-good">Save {usd(s.save)}</span>
                        <span className="block text-[13px] text-muted-foreground">
                          {pct(s.spent ? s.save / s.spent : 0)} of spend
                        </span>
                      </>
                    ) : (
                      <span className="text-muted-foreground">Already cheapest</span>
                    )}
                  </span>
                  <ChevronRight
                    className="size-4 shrink-0 text-muted-foreground group-hover/row:text-foreground"
                    aria-hidden
                  />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <div className="view-pair xl:grid-cols-2">
        <Card title="Price by channel" id="ch-cmp">
          {multi.length ? (
            <EChart
              option={compare}
              height={300}
              minWidth={40 + multi.length * 100}
              label="Price of the same model on each channel"
            />
          ) : (
            <Empty>No model is bought through more than one channel</Empty>
          )}
        </Card>
        <Card
          title="Input vs output price"
          subtitle="Per 1M tokens, on log scales. Bigger bubbles are more spend."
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
