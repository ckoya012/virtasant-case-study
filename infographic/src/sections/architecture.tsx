import { type PointerEvent, type ReactNode, useState } from "react";
import overview from "@/assets/dashboard/overview.webp";
import type { LogoName } from "@/components/logo";
import { Swipe, Tap } from "@/components/section";
import { CHANNELS, type ChannelId, TRACES } from "@/data/content";
import icons from "@/data/icons.json";
import { cn } from "@/lib/utils";

/*
 * The whole system in one picture, drawn from the Pulumi code:
 *   providers and keys   infra/{openai,anthropic,gemini,gcp,azure,aws}/components
 *   collectors, lake     infra/billing/components/{collectors,lake,analytics,azure_focus,cur_export,alerts}.py
 * Coordinates are the SVG's own 1400 x 970 units.
 */
const W = 1400;
const H = 970;
const ROW: Record<ChannelId, number> = { openai: 130, anthropic: 206, gemini: 282, vertex: 384, "azure-openai": 460, bedrock: 536 };
const GOOGLE = (ROW.gemini + ROW.vertex) / 2;
const FX = 626;
const INK = "#222222";
const RED = "#e50010";
const SAND = "#f4f1ec";
const STONE = "#d6cfc6";
const GREY = "#5f5a55";

/** Curve from one box edge to the next, leaving and arriving level. */
const link = (x1: number, y1: number, x2: number, y2: number) => `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`;

/** Full service names, shown when a logo is hovered or tapped. */
const SERVICE: Partial<Record<LogoName, string>> = {
  "logos:aws": "Amazon Web Services",
  "logos:aws-athena": "Amazon Athena",
  "logos:aws-bedrock": "Amazon Bedrock",
  "logos:aws-cloudwatch": "Amazon CloudWatch",
  "logos:aws-eventbridge": "Amazon EventBridge",
  "logos:aws-iam": "AWS Identity and Access Management (IAM)",
  "logos:aws-kms": "AWS Key Management Service (KMS)",
  "logos:aws-lambda": "AWS Lambda",
  "logos:aws-s3": "Amazon S3",
  "logos:aws-secrets-manager": "AWS Secrets Manager",
  "logos:aws-sns": "Amazon Simple Notification Service (SNS)",
  "logos:aws-sqs": "Amazon Simple Queue Service (SQS)",
};

/** Marks an element as a hover target; the diagram's one label reads these and draws above the logo. */
const tipFor = (name: LogoName, x: number, y: number, size: number, label = SERVICE[name]) =>
  label ? { "data-tip": label, "data-tip-x": x + size / 2, "data-tip-y": y } : {};

function SvgLogo({ name, x, y, size, label }: { name: LogoName; x: number; y: number; size: number; label?: string }) {
  const icon = icons[name];
  return (
    <g {...tipFor(name, x, y, size, label)}>
      <rect x={x - 4} y={y - 4} width={size + 8} height={size + 8} fill="transparent" />
      <svg x={x} y={y} width={size} height={size} viewBox={`0 0 ${icon.width} ${icon.height}`} aria-hidden dangerouslySetInnerHTML={{ __html: icon.body }} />
    </g>
  );
}

interface Tip {
  label: string;
  x: number;
  y: number;
}

/** Drawn last, so it sits over everything. Kept inside the picture's edges. */
function TipLabel({ label, x, y }: Tip) {
  const w = 360;
  const cx = Math.min(Math.max(x, 100), W - 150);
  return (
    <foreignObject x={cx - w / 2} y={y - 44} width={w} height={40} className="pointer-events-none">
      <div className="flex h-full items-center justify-center">
        <span role="tooltip" className="whitespace-nowrap rounded-sm bg-hm-ink px-3 py-1 text-[16px] font-semibold leading-snug text-white ring-2 ring-white">
          {label}
        </span>
      </div>
    </foreignObject>
  );
}

function Box({ x, y, w, h, logo, title, sub, fill = "#fff", dark }: { x: number; y: number; w: number; h: number; logo?: LogoName; title: string; sub?: string; fill?: string; dark?: boolean }) {
  const tx = logo ? x + 56 : x + 16;
  return (
    <g {...(logo ? tipFor(logo, x + 13, y - 16, 32) : {})}>
      <rect x={x} y={y - h / 2} width={w} height={h} rx={4} fill={fill} />
      {logo && <SvgLogo name={logo} x={x + 13} y={y - 16} size={32} />}
      <text x={tx} y={sub ? y - 4 : y + 6} fontSize={16.5} fontWeight={600} fill={dark ? "#fff" : INK}>
        {title}
      </text>
      {sub && (
        <text x={tx} y={y + 17} fontSize={14.5} fill={dark ? "#ffffffcc" : GREY}>
          {sub}
        </text>
      )}
    </g>
  );
}

const REPORTS: { ids: ChannelId[]; y: number; logo: LogoName; title: string; sub: string }[] = [
  { ids: ["openai"], y: ROW.openai, logo: "logos:openai-icon", title: "Costs + Usage APIs", sub: "Dollars, tokens, requests" },
  { ids: ["anthropic"], y: ROW.anthropic, logo: "logos:claude-icon", title: "Cost + Usage APIs", sub: "Dollars, tokens, requests" },
  { ids: ["gemini", "vertex"], y: GOOGLE, logo: "si:googlebigquery", title: "Billing export", sub: "Into BigQuery" },
  { ids: ["azure-openai"], y: ROW["azure-openai"], logo: "logos:azure-icon", title: "Daily cost export", sub: "Blob Storage + Event Grid" },
  { ids: ["bedrock"], y: ROW.bedrock, logo: "logos:aws-s3", title: "Cost and Usage Report", sub: "Written straight to Landing" },
];
const COLLECTORS: { ids: ChannelId[]; y: number; title: string; sub: string }[] = [
  { ids: ["openai"], y: ROW.openai, title: "collect-openai", sub: "Every 5 minutes" },
  { ids: ["anthropic"], y: ROW.anthropic, title: "collect-anthropic", sub: "Every 5 minutes" },
  { ids: ["gemini", "vertex"], y: GOOGLE, title: "collect-gcp", sub: "Every 5 minutes" },
  { ids: ["azure-openai"], y: ROW["azure-openai"], title: "load-azure-focus", sub: "On arrival + hourly" },
];
/** Shared by every function (collectors.py, gcp/components/billing_reader.py). */
const OPS: { name: string; logo: LogoName; x: number; label?: string }[] = [
  { name: "Provider keys", logo: "logos:aws-secrets-manager", x: 550 },
  { name: "Google access, no key", logo: "logos:aws-iam", x: 687 },
  { name: "One ECR image", logo: "logos:aws-lambda", x: 883, label: "Amazon Elastic Container Registry (ECR)" },
  { name: "30-day logs", logo: "logos:aws-cloudwatch", x: 1034, label: "Amazon CloudWatch Logs" },
];
/** Monthly limits per team (openai/spending.py, aws/spend_caps.py, azure/foundry.py, gcp/projects.py). */
const PROVIDER: Partial<Record<LogoName, string>> = {
  "logos:openai-icon": "OpenAI",
  "logos:azure-icon": "Azure Foundry",
  "logos:google-gemini-icon": "Google AI Studio",
  "logos:google-cloud": "GCP Vertex AI",
};
const LIMITS: { does: string; logos: LogoName[] }[] = [
  { does: "Block calls", logos: ["logos:openai-icon", "logos:azure-icon", "logos:aws-bedrock"] },
  { does: "Warn only", logos: ["logos:google-gemini-icon", "logos:google-cloud"] },
];
const FAIL_Y = 740;
const STACKS: { name: string; logo: LogoName }[] = [
  { name: "openai", logo: "logos:openai-icon" },
  { name: "anthropic", logo: "logos:claude-icon" },
  { name: "gemini", logo: "logos:google-gemini-icon" },
  { name: "gcp", logo: "logos:google-cloud" },
  { name: "azure", logo: "logos:azure-icon" },
  { name: "aws", logo: "logos:aws" },
  { name: "billing", logo: "logos:aws-lambda" },
];
/** Landing is a column, so every source has its own straight wire into it. */
const LANDING = { x: 808, w: 100, top: 99, bottom: 657 };
const LAKE = { x: 948, w: 200, line: 972 };
/** The load step sits after Landing: Bedrock's file arrives there first and starts load-aws-cur;
 *  every other Lambda writes Landing, then Bronze, in one run. */
const LOAD = { y: 99, h: 72 };
/** Bronze, Silver and Gold are Iceberg tables in one S3 Tables bucket (lake.py). */
const TABLES_BOX = { top: 187, bottom: 534 };
const TIER_Y = { bronze: 277, silver: 397, gold: 491, athena: 626 };

const HINT = "Interactive: click a provider to trace its data. Hover over an AWS logo for its name.";

export function Architecture() {
  const [sel, setSel] = useState<ChannelId | null>(null);
  const on = (ids?: ChannelId[]) => !sel || (ids ? ids.includes(sel) : false);
  const dim = (ids?: ChannelId[]) => cn("fade", !on(ids) && "opacity-15");
  const [tip, setTip] = useState<Tip | null>(null);
  const showTip = (e: PointerEvent<SVGSVGElement>) => {
    const d = (e.target as Element).closest<SVGElement>("[data-tip]")?.dataset;
    setTip(d?.tip ? { label: d.tip, x: Number(d.tipX), y: Number(d.tipY) } : null);
  };
  const pick = (id: ChannelId) => setSel((s) => (s === id ? null : id));

  const everyone = CHANNELS.map((c) => c.id);
  const line = (key: string, d: string, ids?: ChannelId[]): ReactNode => (
    <g key={key} className={ids ? dim(ids) : undefined}>
      <path d={d} fill="none" stroke={sel && on(ids) ? RED : STONE} strokeWidth={sel && on(ids) ? 3 : 2.5} markerEnd="url(#arrow)" />
      <path d={d} fill="none" stroke={RED} strokeWidth={5} strokeLinecap="round" className="flow" />
    </g>
  );

  return (
    <div>
      <div className="flex items-start gap-2.5 text-base">
        <Tap />
        {/* Every message sits in the same cell, so the tallest one sets the height and the diagram never moves. */}
        <p className="grid pt-0.5" aria-live="polite">
          {[null, ...everyone].map((id) => (
            <span key={id ?? "hint"} className={cn("[grid-area:1/1]", id !== sel && "invisible")}>
              {id ? TRACES[id] : HINT}
            </span>
          ))}
        </p>
      </div>
      <Swipe />
      <div className="mt-2 overflow-x-auto" tabIndex={0} role="region" aria-label="Architecture diagram">
        <svg viewBox={`0 0 ${W} ${H}`} onPointerOver={showTip} onPointerLeave={(e) => e.pointerType === "mouse" && setTip(null)} className="block w-full min-w-[1240px] font-sans" role="img" aria-label="End-to-end architecture: six AI providers publish cost and usage reports; Lambda functions in AWS collect them into an S3 bucket; bronze, silver and gold Apache Iceberg tables in S3 Tables are built and checked; Athena serves the dashboard. Failed loads go to a dead-letter queue, which raises an alarm and an email. Airflow, on MWAA or Astronomer, is the alternative to EventBridge. The cloud side is built with Pulumi.">
          <defs>
            <marker id="arrow" viewBox="0 0 10 10" refX={9} refY={5} markerWidth={11} markerHeight={11} markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0,0 L10,5 L0,10 Z" fill={RED} />
            </marker>
            <marker id="arrow-ink" viewBox="0 0 10 10" refX={9} refY={5} markerWidth={11} markerHeight={11} markerUnits="userSpaceOnUse" orient="auto">
              <path d="M0,0 L10,5 L0,10 Z" fill={INK} />
            </marker>
          </defs>
          {/* Column titles */}
          {(
            [
              [0, "Teams call AI"],
              [250, "Providers report"],
              [544, "AWS collects, cleans and checks"],
              [1196, "Leaders decide"],
            ] as const
          ).map(([x, t]) => (
            <text key={t} x={x} y={26} fontSize={22} fontWeight={650} letterSpacing="-0.02em" fill={INK}>
              {t}
            </text>
          ))}

          {/* Provider groups */}
          <rect x={0} y={44} width={214} height={282} rx={4} fill={SAND} />
          <text x={16} y={78} fontSize={16} fontWeight={600} fill={INK}>
            Direct LLM calls
          </text>
          <rect x={0} y={340} width={214} height={272} rx={4} fill={SAND} />
          <text x={16} y={594} fontSize={15.5} fontWeight={600} fill={INK}>
            LLM calls through a cloud
          </text>

          {/* AWS account */}
          <rect x={530} y={44} width={636} height={798} rx={4} fill={SAND} />
          <SvgLogo name="logos:aws" x={1102} y={44} size={44} />

          {/* The Iceberg tables */}
          <rect x={LAKE.x - 9} y={TABLES_BOX.top} width={LAKE.w + 18} height={TABLES_BOX.bottom - TABLES_BOX.top} rx={4} fill="#fff" />
          <SvgLogo name="logos:aws-s3" x={LAKE.line + 14} y={TABLES_BOX.top + 12} size={34} label="Amazon S3 Tables" />
          <text x={LAKE.line + 56} y={TABLES_BOX.top + 26} fontSize={17} fontWeight={650} fill={INK}>
            S3 Tables
          </text>
          <text x={LAKE.line + 56} y={TABLES_BOX.top + 45} fontSize={14.5} fill={INK}>
            Apache Iceberg
          </text>

          {/* Lines, under the boxes */}
          {line("a-openai", link(204, ROW.openai, 250, ROW.openai), ["openai"])}
          {line("a-anthropic", link(204, ROW.anthropic, 250, ROW.anthropic), ["anthropic"])}
          {line("a-gemini", link(204, ROW.gemini, 250, GOOGLE), ["gemini"])}
          {line("a-vertex", link(204, ROW.vertex, 250, GOOGLE), ["vertex"])}
          {line("a-azure", link(204, ROW["azure-openai"], 250, ROW["azure-openai"]), ["azure-openai"])}
          {line("a-bedrock", link(204, ROW.bedrock, 250, ROW.bedrock), ["bedrock"])}
          {REPORTS.filter((r) => r.y !== ROW.bedrock).map((r) => line(`b-${r.y}`, `M494,${r.y} H550`, r.ids))}
          {line("b-fx", `M494,${FX} H550`)}
          {COLLECTORS.map((c) => line(`c-${c.y}`, `M764,${c.y} H${LANDING.x}`, c.ids))}
          {line("c-fx", `M764,${FX} H${LANDING.x}`)}
          {line("c-cur", `M494,${ROW.bedrock} H${LANDING.x}`, ["bedrock"])}
          {line("d-0", `M${LANDING.x + LANDING.w},${LOAD.y + LOAD.h / 2} H${LAKE.x}`, everyone)}
          {line("d-1", `M${LAKE.line},${LOAD.y + LOAD.h} V${TIER_Y.bronze - 29}`, everyone)}
          {line("d-2", `M${LAKE.line},${TIER_Y.bronze + 29} V${TIER_Y.silver - 29}`, everyone)}
          {line("d-3", `M${LAKE.line},${TIER_Y.silver + 29} V${TIER_Y.gold - 29}`, everyone)}
          {line("d-4", `M${LAKE.line},${TIER_Y.gold + 29} V${TIER_Y.athena - 31}`, everyone)}
          {line("e-1", `M${LAKE.x + LAKE.w},${TIER_Y.athena} H1196`, everyone)}

          {/* Channels */}
          {CHANNELS.map((c) => (
            <g
              key={c.id}
              role="button"
              tabIndex={0}
              aria-pressed={sel === c.id}
              aria-label={`Trace ${c.name}`}
              className={cn("fade cursor-pointer", !on([c.id]) && "opacity-45")}
              onClick={() => pick(c.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  pick(c.id);
                }
              }}
            >
              <Box x={10} y={ROW[c.id]} w={194} h={62} logo={c.logo} title={c.name} />
              <circle cx={202} cy={ROW[c.id] - 30} r={10} fill={RED} />
              <path d={`M197,${ROW[c.id] - 30} H207 M202,${ROW[c.id] - 35} V${ROW[c.id] - 25}`} stroke="#fff" strokeWidth={2} />
            </g>
          ))}

          {/* Reports */}
          {REPORTS.map((r) => (
            <g key={r.y} className={dim(r.ids)}>
              <Box x={250} y={r.y} w={244} h={62} logo={r.logo} title={r.title} sub={r.sub} fill={SAND} />
            </g>
          ))}
          <Box x={250} y={FX} w={244} h={62} title="Exchange rates" sub="Bank of Canada, daily" fill={SAND} />

          {/* Collectors */}
          <SvgLogo name="logos:aws-eventbridge" x={550} y={57} size={30} />
          <text x={590} y={78} fontSize={15.5} fill={INK}>
            EventBridge starts these Lambda functions
          </text>
          {COLLECTORS.map((c) => (
            <g key={c.y} className={dim(c.ids)}>
              <Box x={550} y={c.y} w={214} h={62} logo="logos:aws-lambda" title={c.title} sub={c.sub} />
            </g>
          ))}
          <Box x={550} y={FX} w={214} h={62} logo="logos:aws-lambda" title="collect-fx" sub="Every hour" />

          {/* The lake */}
          <rect x={LANDING.x} y={LANDING.top} width={LANDING.w} height={LANDING.bottom - LANDING.top} rx={4} fill="#fff" />
          <SvgLogo name="logos:aws-s3" x={LANDING.x + 14} y={LANDING.top + 18} size={38} />
          <text x={LANDING.x + 14} y={LANDING.top + 84} fontSize={19} fontWeight={650} fill={INK}>
            Landing
          </text>
          {["S3 bucket", "Original files,", "kept as sent"].map((t, i) => (
            <text key={t} x={LANDING.x + 14} y={LANDING.top + 110 + i * 20} fontSize={13.5} fill={GREY}>
              {t}
            </text>
          ))}
          <rect x={LAKE.x} y={LOAD.y} width={LAKE.w} height={LOAD.h} rx={4} fill="#fff" />
          <SvgLogo name="logos:aws-lambda" x={LAKE.x + 12} y={LOAD.y + 20} size={32} />
          <text x={LAKE.x + 54} y={LOAD.y + 24} fontSize={16.5} fontWeight={600} fill={INK}>
            Load as rows
          </text>
          <text x={LAKE.x + 54} y={LOAD.y + 43} fontSize={13.5} fill={GREY}>
            Bedrock: load-aws-cur
          </text>
          <text x={LAKE.x + 54} y={LOAD.y + 61} fontSize={13.5} fill={GREY}>
            Others: same Lambda
          </text>
          <Tier y={TIER_Y.bronze} name="Bronze" sub="The same data as rows" fill="#d9c3b0" />
          <Tier y={TIER_Y.silver} name="Silver" sub="One shape, in US dollars" fill="#dcdcdc" />
          <Tier y={TIER_Y.gold} name="Gold" sub="10 tables for answers" fill="#ecd9a0" />
          <SvgLogo name="logos:aws-lambda" x={LAKE.line + 14} y={321} size={30} />
          <text x={LAKE.line + 50} y={333} fontSize={14.5} fontWeight={600} fill={INK}>
            refresh-medallion
          </text>
          <text x={LAKE.line + 50} y={352} fontSize={14} fill={GREY}>
            Every 5 minutes
          </text>
          <text x={LAKE.line + 14} y={560} fontSize={15} fontWeight={600} fill={INK}>
            Then 29 checks
          </text>
          <text x={LAKE.line + 14} y={579} fontSize={14.5} fill={GREY}>
            Great Expectations
          </text>
          <Box x={LAKE.x} y={TIER_Y.athena} w={LAKE.w} h={62} logo="logos:aws-athena" title="Athena" sub="SQL, Glue catalog" />

          {/* When a load fails: dashed, because no data moves here */}
          {[`M572,${FX + 41} V${FAIL_Y - 31}`, `M762,${FAIL_Y} H800`, `M950,${FAIL_Y} H990`].map((d) => (
            <path key={d} d={d} fill="none" stroke={INK} strokeWidth={2} strokeDasharray="5 4" markerEnd="url(#arrow-ink)" />
          ))}
          <text x={586} y={691} fontSize={15} fill={INK}>
            Failed loads, after 2 retries
          </text>
          <text x={800} y={691} fontSize={15} fill={INK}>
            Also failed runs, stale data and failed checks
          </text>
          <Box x={550} y={FAIL_Y} w={212} h={62} logo="logos:aws-sqs" title="Dead-letter queue" sub="SQS, kept 14 days" />
          <Box x={800} y={FAIL_Y} w={150} h={62} logo="logos:aws-cloudwatch" title="26 alarms" sub="CloudWatch" />
          <Box x={990} y={FAIL_Y} w={158} h={62} logo="logos:aws-sns" title="Email" sub="SNS topic" />

          {/* Shared by every function */}
          {OPS.map((o) => (
            <g key={o.name} {...tipFor(o.logo, o.x, 794, 28, o.label)}>
              <SvgLogo name={o.logo} x={o.x} y={794} size={28} label={o.label} />
              <text x={o.x + 35} y={813} fontSize={14.5} fill={INK}>
                {o.name}
              </text>
            </g>
          ))}

          {/* Spend limits and test traffic */}
          <rect x={0} y={676} width={214} height={166} rx={4} fill={SAND} />
          <text x={16} y={710} fontSize={16.5} fontWeight={600} fill={INK}>
            Monthly spend limits
          </text>
          {LIMITS.map((l, i) => (
            <g key={l.does}>
              <text x={16} y={757 + i * 48} fontSize={15} fill={INK}>
                {l.does}
              </text>
              {l.logos.map((n, j) => (
                <SvgLogo key={n} name={n} x={104 + j * 35} y={738 + i * 48} size={28} label={PROVIDER[n]} />
              ))}
            </g>
          ))}
          <rect x={250} y={676} width={244} height={166} rx={4} fill={SAND} />
          <SvgLogo name="logos:aws-lambda" x={263} y={694} size={34} />
          <text x={308} y={708} fontSize={16.5} fontWeight={600} fill={INK}>
            llm-dummy-traffic
          </text>
          <text x={308} y={728} fontSize={14.5} fill={GREY}>
            Every hour
          </text>
          <text x={266} y={776} fontSize={15} fill={INK}>
            Small test calls with every key,
          </text>
          <text x={266} y={798} fontSize={15} fill={INK}>
            so each bill has data
          </text>

          {/* Dashboard */}
          <rect x={1196} y={44} width={204} height={613} rx={4} fill={INK} />
          <SvgLogo name="logos:nextjs-icon" x={1214} y={62} size={38} label="Next.js" />
          <SvgLogo name="logos:react" x={1266} y={62} size={38} label="React" />
          <text x={1214} y={134} fontSize={22} fontWeight={650} fill="#fff">
            Dashboard
          </text>
          <text x={1214} y={157} fontSize={15} fill="#ffffffcc">
            10 views
          </text>
          <svg x={1214} y={176} width={168} height={156} viewBox="0 0 168 156" aria-hidden>
            <rect width={168} height={156} fill="#fff" />
            <image href={overview} x={-140} y={-284} width={706} height={441} />
          </svg>
          {["Total spend", "Why it moved", "Best price", "Waste"].map((q, i) => (
            <text key={q} x={1214} y={386 + i * 48} fontSize={20} fontWeight={600} fill="#fff">
              {q}
            </text>
          ))}
          <text x={1214} y={602} fontSize={15} fill="#ffffffcc">
            Runs on a laptop today.
          </text>
          <text x={1214} y={624} fontSize={15} fill="#ffffffcc">
            Hosting comes next.
          </text>

          {/* The alternative to EventBridge and Lambda: outlined, because it is not built */}
          <rect x={1197} y={677} width={202} height={164} rx={4} fill="none" stroke={INK} strokeWidth={2} strokeDasharray="5 4" />
          <SvgLogo name="logos:airflow-icon" x={1212} y={693} size={34} />
          <text x={1256} y={708} fontSize={16.5} fontWeight={600} fill={INK}>
            Or use Airflow
          </text>
          <text x={1256} y={727} fontSize={13.5} fill={GREY}>
            MWAA or Astronomer
          </text>
          {["Runs the same steps", "as one DAG. I chose", "EventBridge to stay", "fully AWS-native."].map((t, i) => (
            <text key={t} x={1212} y={761 + i * 21} fontSize={14.5} fill={INK}>
              {t}
            </text>
          ))}

          {/* Infrastructure as code */}
          <rect x={0} y={862} width={W} height={108} rx={4} fill={INK} />
          <SvgLogo name="logos:pulumi-icon" x={22} y={890} size={52} />
          <text x={88} y={912} fontSize={22} fontWeight={650} fill="#fff">
            Built with Pulumi
          </text>
          <text x={88} y={936} fontSize={15} fill="#ffffffcc">
            Infrastructure as code, in Python
          </text>
          <text x={344} y={890} fontSize={15} fill="#ffffffcc">
            One registry file names every team, app, key and budget for seven stacks
          </text>
          {STACKS.map((k, n) => (
            <g key={k.name}>
              <rect x={344 + n * 116} y={904} width={110} height={48} rx={4} fill="#fff" />
              <SvgLogo name={k.logo} x={353 + n * 116} y={916} size={24} />
              <text x={383 + n * 116} y={933} fontSize={14} fontWeight={600} fill={INK}>
                {k.name}
              </text>
            </g>
          ))}
          <SvgLogo name="logos:aws-kms" x={1174} y={879} size={30} />
          <text x={1214} y={899} fontSize={15} fill="#fff">
            Encrypted state in S3
          </text>
          <rect x={1174} y={923} width={30} height={30} rx={4} fill="#fff" />
          <SvgLogo name="logos:github-actions" x={1178} y={927} size={22} />
          <text x={1214} y={943} fontSize={15} fill="#fff">
            Tests on every push
          </text>

          {tip && <TipLabel {...tip} />}
        </svg>
      </div>
    </div>
  );
}

function Tier({ y, name, sub, fill }: { y: number; name: string; sub: string; fill: string }) {
  return (
    <g>
      <rect x={LAKE.x} y={y - 29} width={LAKE.w} height={58} rx={4} fill={fill} />
      <text x={LAKE.x + 16} y={y - 4} fontSize={21} fontWeight={650} fill={INK}>
        {name}
      </text>
      <text x={LAKE.x + 16} y={y + 17} fontSize={14.5} fill={INK}>
        {sub}
      </text>
    </g>
  );
}
