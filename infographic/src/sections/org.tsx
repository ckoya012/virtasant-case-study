import { useState } from "react";
import { Logo, type LogoName } from "@/components/logo";
import { Chip, Section } from "@/components/section";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { APPS, AZURE_WAITING, CHANNELS, CHECKED_AT, channel, DEPARTMENTS } from "@/data/content";

const PARTS = [
  { text: "app2201", label: "app id", note: "permanent", color: "bg-hm-red text-white" },
  { text: "care-bot", label: "short name", note: "human", color: "bg-hm-ink text-white" },
  { text: "prod", label: "env", note: "", color: "bg-hm-grey text-white" },
  { text: "01", label: "rotation", note: "", color: "bg-hm-stone text-hm-ink" },
];

const LEVELS: { level: string; cells: Partial<Record<string, string>> }[] = [
  { level: "Department", cells: { bedrock: "organizational unit (OU)", "azure-openai": "management group", vertex: "folder", gemini: "folder" } },
  { level: "Team", cells: { bedrock: "OU", "azure-openai": "management group", vertex: "folder", gemini: "folder" } },
  { level: "Team env", cells: { openai: "project", anthropic: "workspace", bedrock: "account", "azure-openai": "subscription", vertex: "project" } },
  { level: "App", cells: { openai: "service account", anthropic: "service account", gemini: "project", bedrock: "inference profile", "azure-openai": "Foundry resource", vertex: "labels + service account" } },
  { level: "Key", cells: { openai: "application programming interface (API) key", anthropic: "API key", gemini: "API key", bedrock: "IAM user key", "azure-openai": "key1 / key2", vertex: "API key" } },
];

export function Org() {
  const [appId, setAppId] = useState("app2201");
  const app = APPS.find((a) => a.id === appId) ?? APPS[0];
  const names = app.names as Record<string, { container: string; app: string; key: string }>;
  return (
    <Section id="org" index="04 · ORG & NAMING" title="Department, team, app" lede={`Every name below is live on the providers (checked ${CHECKED_AT}).`}>
      {/* Name anatomy */}
      <div className="grid gap-10 lg:grid-cols-[1.2fr_1fr]">
        <div>
          <div className="flex flex-wrap items-start gap-x-1 gap-y-4 font-mono text-xl font-semibold sm:text-3xl" role="img" aria-label="app2201--care-bot--prod--01: app id, short name, env, rotation">
            {PARTS.map((p, i) => (
              <span key={p.text} className="flex items-start gap-1">
                {i > 0 && <span className="px-0.5 py-1 text-muted-foreground">--</span>}
                <span className="flex flex-col items-center">
                  <span className={`px-2 py-1 ${p.color}`}>{p.text}</span>
                  <span className="mt-2 font-sans text-[11px] font-semibold uppercase tracking-widest">{p.label}</span>
                  {p.note && <span className="font-sans text-[11px] font-normal text-muted-foreground">{p.note}</span>}
                </span>
              </span>
            ))}
          </div>
          <div className="mt-8 grid gap-px bg-border sm:grid-cols-3">
            {[
              ["--", "splits parts", "care-bot keeps its hyphen"],
              ["hl--", "only when global", "hl--app1301--llm-gateway--prod"],
              ["_", "Bedrock only", "app2201_care-bot_prod_claude-haiku"],
            ].map(([k, l, ex]) => (
              <div key={k} className="bg-white p-4">
                <p className="font-mono text-2xl font-bold text-hm-red">{k}</p>
                <p className="text-sm font-semibold">{l}</p>
                <p className="mt-1 break-all font-mono text-[11px] text-muted-foreground">
                  {ex}
                </p>
              </div>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-px self-start bg-border">
          {[
            ["Container tags", "cost-center · team · env"],
            ["App tags", "cost-center · app-id · env"],
            ["Never in a name", "cost center"],
            ["Validated before deploy", "≤ 30 characters on Google Cloud Platform (GCP)"],
          ].map(([h, v]) => (
            <div key={h} className="bg-hm-paper p-4">
              <p className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">{h}</p>
              <p className="mt-1 font-mono text-sm font-semibold">{v}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Org tree */}
      <h3 className="mt-16 text-2xl font-bold">The org, as deployed</h3>
      <div className="mt-5 grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        {DEPARTMENTS.map((d) => (
          <div key={d.slug} className="flex flex-col bg-white">
            <div className="bg-hm-ink px-3 py-2 text-white">
              <p className="text-sm font-semibold leading-tight">{d.name}</p>
              <p className="font-mono text-[10px] text-white/60">{d.slug}</p>
            </div>
            {d.subs.map((s) => (
              <div key={s.slug} className="border-t border-border px-3 py-2">
                <p className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground">{s.name}</p>
                {s.teams.map((t) => (
                  <div key={t.slug} className="mt-1.5">
                    <p className="flex items-center justify-between gap-2 text-sm font-semibold">
                      {t.name} <span className="whitespace-nowrap font-mono text-[10px] font-normal text-hm-red">{t.costCenter}</span>
                    </p>
                    <ul className="mt-1 space-y-1">
                      {t.apps.map((a) => (
                        <li key={a.id}>
                          <button
                            type="button"
                            onClick={() => setAppId(a.id)}
                            className={`flex w-full items-center justify-between gap-1 border px-1.5 py-1 text-left text-xs transition-colors ${a.id === appId ? "border-hm-red bg-hm-red text-white" : "border-border hover:border-hm-ink"}`}
                          >
                            <span className="truncate font-mono">{a.short}</span>
                            <span className="flex -space-x-0.5">
                              {a.channels.map((c) => (
                                <Logo key={c} name={channel(c).logo} className="size-3.5 rounded-full bg-white" />
                              ))}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            ))}
          </div>
        ))}
      </div>

      {/* Live names for the chosen app */}
      <div className="mt-8 border-2 border-hm-ink">
        <div className="flex flex-wrap items-center justify-between gap-3 bg-hm-ink px-4 py-3 text-white">
          <p className="font-mono text-lg font-semibold">
            {app.id} · {app.short}
          </p>
          <div className="flex flex-wrap gap-2">
            <Chip tone="red">{app.team.costCenter}</Chip>
            <Chip>
              {app.team.slug}--prod
            </Chip>
          </div>
        </div>
        <ToggleGroup type="single" value={appId} onValueChange={(v) => v && setAppId(v)} className="flex flex-wrap justify-start gap-1 border-b border-border p-2" aria-label="App">
          {APPS.map((a) => (
            <ToggleGroupItem key={a.id} value={a.id} className="h-7 rounded-none px-2 font-mono text-xs data-[state=on]:bg-hm-red data-[state=on]:text-white">
              {a.short}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                <th className="px-4 py-2 font-medium">Channel</th>
                <th className="px-4 py-2 font-medium">Team env</th>
                <th className="px-4 py-2 font-medium">App's own</th>
                <th className="px-4 py-2 font-medium">Key</th>
              </tr>
            </thead>
            <tbody>
              {CHANNELS.filter((c) => names[c.id] || (c.id === "azure-openai" && AZURE_WAITING[app.id])).map((c) => {
                const n = names[c.id];
                return (
                  <tr key={c.id} className="border-t border-border">
                    <td className="px-4 py-2.5">
                      <span className="flex items-center gap-2 font-medium">
                        <Logo name={c.logo} className="size-5" /> {c.name}
                      </span>
                    </td>
                    {n ? (
                      <>
                        <td className="px-4 py-2.5 font-mono text-xs">{n.container}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{n.app}</td>
                        <td className="px-4 py-2.5 font-mono text-xs">{n.key.replace(/^IAM user /, "Identity and Access Management (IAM) user ")}</td>
                      </>
                    ) : (
                      <td colSpan={3} className="px-4 py-2.5 text-xs text-hm-red">
                        waiting for an Azure subscription ({AZURE_WAITING[app.id]})
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Levels × providers */}
      <h3 className="mt-16 text-2xl font-bold">The same five levels on every provider</h3>
      <div className="mt-5 overflow-x-auto border border-border">
        <table className="w-full min-w-[760px] bg-white text-sm">
          <thead>
            <tr>
              <th className="w-32 px-4 py-3" />
              {CHANNELS.map((c) => (
                <th key={c.id} className="px-3 py-3 text-left">
                  <span className="flex items-center gap-2 font-semibold">
                    <Logo name={c.logo as LogoName} className="size-6" /> {c.name}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {LEVELS.map((l) => (
              <tr key={l.level} className="border-t border-border">
                <th scope="row" className={`px-4 py-3 text-left font-semibold ${l.level === "Team env" ? "bg-hm-red text-white" : ""}`}>
                  {l.level}
                </th>
                {CHANNELS.map((c) => (
                  <td key={c.id} className={`px-3 py-3 ${l.level === "Team env" ? "bg-hm-red/5 font-semibold" : ""}`}>
                    {l.cells[c.id] ?? <span className="text-hm-stone">—</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="mt-3 text-sm text-muted-foreground">
        <span className="font-semibold text-hm-red">Team env</span> is the billing boundary: the one thing every bill names.
      </p>
    </Section>
  );
}
