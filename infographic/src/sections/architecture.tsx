import { Bolt, Clock, Repeat, ShieldCheck } from "lucide-react";
import type { ReactNode } from "react";
import { Logo, type LogoName } from "@/components/logo";
import { Section } from "@/components/section";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { CHANNELS } from "@/data/content";
import { cn } from "@/lib/utils";

const TIERS = [
  { name: "Landing", color: "bg-tier-landing", tables: ["JavaScript Object Notation (JSON)", "Parquet", "as received"], tip: "Originals, byte for byte" },
  { name: "Bronze", color: "bg-tier-bronze", tables: ["8 sources", "snapshots"], tip: "Typed 1:1 per source, partitioned by month" },
  { name: "Silver", color: "bg-tier-silver", tables: ["cost_line", "usage_line", "6 dims"], tip: "Conformed, attributed, in US dollars (USD)" },
  { name: "Gold", color: "bg-tier-gold", tables: ["spend_daily ★", "+ 9 more"], tip: "Answers at question grain" },
];

function Node({ logo, label, tip, className, children }: { logo?: LogoName; label: string; tip: string; className?: string; children?: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div tabIndex={0} className={cn("flex items-center gap-2 border border-border bg-white px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-hm-red", className)}>
          {logo && <Logo name={logo} className="size-6" />}
          <span className="font-medium">{label}</span>
          {children}
        </div>
      </TooltipTrigger>
      <TooltipContent className="rounded-none">{tip}</TooltipContent>
    </Tooltip>
  );
}

function Arrow() {
  return (
    <div className="flex items-center justify-center py-2 lg:py-0" aria-hidden>
      <div className="relative h-8 w-0.5 bg-hm-ink lg:h-0.5 lg:w-full">
        <span className="absolute -bottom-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 border-b-2 border-r-2 border-hm-ink lg:bottom-auto lg:left-auto lg:-right-0.5 lg:top-1/2 lg:-translate-y-1/2 lg:translate-x-0 lg:-rotate-45" />
      </div>
    </div>
  );
}

export function Architecture() {
  return (
    <Section id="architecture" index="02 · ARCHITECTURE" title="Provider to answer, serverless" lede="One Amazon Web Services (AWS) region. Google Cloud Platform (GCP) read keyless, Azure pushed by webhook." tone="paper">
      <div className="grid items-center gap-2 lg:grid-cols-[1.1fr_0.35fr_1fr_0.35fr_2.6fr_0.35fr_1fr]">
        <div className="flex flex-col gap-2">
          {CHANNELS.map((c) => (
            <Node key={c.id} logo={c.logo} label={c.name} tip={c.via === "direct" ? "Admin application programming interface (API), polled" : "Billing export"} />
          ))}
        </div>
        <Arrow />
        <div className="flex flex-col gap-2">
          <Node logo="logos:aws-eventbridge" label="EventBridge" tip="5-minute and hourly schedules" />
          <Node logo="logos:aws-lambda" label="7 Lambdas" tip="One container image, Python 3.14" />
          <Node logo="logos:aws-secrets-manager" label="Secrets" tip="Admin keys, never in Pulumi state" />
          <Node logo="logos:google-cloud" label="Workload Identity Federation (WIF)" tip="Keyless read of the GCP billing export" />
          <Node logo="logos:azure-icon" label="Event Grid" tip="Azure export lands → webhook → load" />
        </div>
        <Arrow />
        <div className="border-2 border-hm-ink bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <span className="flex items-center gap-2 font-semibold">
              <Logo name="logos:aws-s3" className="size-6" /> Amazon Simple Storage Service (S3) Tables · Apache Iceberg
            </span>
            <span className="flex items-center gap-1 bg-hm-red px-2 py-0.5 font-mono text-[11px] text-white">
              <ShieldCheck className="size-3.5" aria-hidden /> Great Expectations (GX) on every refresh
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {TIERS.map((t) => (
              <Tooltip key={t.name}>
                <TooltipTrigger asChild>
                  <div tabIndex={0} className="flex flex-col border border-border outline-none focus-visible:ring-2 focus-visible:ring-hm-red">
                    <div className={cn("h-2", t.color)} />
                    <div className="p-2">
                      <p className="text-sm font-semibold">{t.name}</p>
                      <ul className="mt-1 space-y-0.5">
                        {t.tables.map((x) => (
                          <li key={x} className="break-words font-mono text-[10.5px] text-muted-foreground">
                            {x}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </TooltipTrigger>
                <TooltipContent className="rounded-none">{t.tip}</TooltipContent>
              </Tooltip>
            ))}
          </div>
          <p className="mt-3 flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
            <Logo name="logos:aws-lambda" className="size-4" /> refresh-medallion · Athena UNLOAD → atomic Iceberg replace
          </p>
        </div>
        <Arrow />
        <div className="flex flex-col gap-2">
          <Node logo="logos:aws-athena" label="Athena" tip="Structured Query Language (SQL) over gold, pay per query" />
          <Node logo="logos:nextjs-icon" label="Dashboard" tip="10 views over gold" />
          <Node logo="logos:aws-cloudwatch" label="26 alarms" tip="Freshness, failures, data quality, restatements" />
          <Node logo="logos:aws-sns" label="Email" tip="Simple Notification Service (SNS) to ops" />
        </div>
      </div>

      <div className="mt-10 grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
        {[
          { icon: Clock, t: "5 min", d: "OpenAI · Claude · GCP polled" },
          { icon: Bolt, t: "on delivery", d: "Cost and Usage Report (CUR) · FinOps Open Cost and Usage Specification (FOCUS) events" },
          { icon: Repeat, t: "5 min, on change", d: "medallion rebuilds changed months" },
          { icon: ShieldCheck, t: "after each refresh", d: "29 expectations → alarms" },
        ].map(({ icon: Icon, t, d }) => (
          <div key={t} className="flex items-center gap-4 bg-white p-5">
            <Icon className="size-8 text-hm-red" aria-hidden />
            <div>
              <p className="font-mono text-sm font-semibold">{t}</p>
              <p className="text-sm text-muted-foreground">{d}</p>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-10 flex flex-wrap items-center gap-x-8 gap-y-4">
        <span className="font-mono text-[11px] uppercase tracking-widest text-muted-foreground">Built with</span>
        {(
          [
            ["logos:pulumi-icon", "Pulumi"],
            ["logos:python", "Python 3.14"],
            ["logos:aws-lambda", "Lambda"],
            ["logos:aws-s3", "S3 Tables"],
            ["logos:aws-athena", "Athena"],
            ["logos:aws-glue", "Glue catalog"],
            ["logos:nextjs-icon", "Next.js"],
            ["logos:react", "React"],
            ["logos:github-actions", "Continuous integration (CI)"],
          ] as const
        ).map(([l, n]) => (
          <span key={n} className="flex items-center gap-2 text-sm">
            <Logo name={l} className="size-6" /> {n}
          </span>
        ))}
        <span className="flex items-center gap-2 text-sm">
          <span className="grid size-6 place-items-center bg-hm-ink font-mono text-[10px] font-bold text-white">GX</span> Great Expectations (GX)
        </span>
      </div>
    </Section>
  );
}
