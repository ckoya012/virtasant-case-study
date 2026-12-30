import { ArrowDown, X } from "lucide-react"
import { type PointerEvent, type ReactNode, useState } from "react"
import overview from "@/assets/dashboard/overview.webp"
import type { LogoName } from "@/components/logo"
import { Swipe, Tap } from "@/components/section"
import {
  CHANNELS,
  type ChannelId,
  channel,
  FUNCTIONS,
  type FunctionId,
  type LayerId,
  LAYERS,
  TRACES,
} from "@/data/content"
import icons from "@/data/icons.json"
import { cn } from "@/lib/utils"

/*
 * The whole system in one picture, drawn from the Pulumi code:
 *   providers and keys   infra/{openai,anthropic,gemini,gcp,azure,aws}/components
 *   dashboard hosting    infra/dashboard/__main__.py
 *   collectors, lake     infra/billing/components/{collectors,lake,analytics,azure_focus,cur_export,alerts}.py
 * Coordinates are the SVG's own 1400 x 970 units.
 */
const W = 1400
const H = 970
const ROW: Record<ChannelId, number> = {
  openai: 130,
  anthropic: 206,
  gemini: 282,
  vertex: 384,
  "azure-openai": 460,
  bedrock: 536,
}
const GOOGLE = (ROW.gemini + ROW.vertex) / 2
const FX = 626
const INK = "#222222"
const RED = "#e50010"
const SAND = "#f4f1ec"
const GREY = "#5f5a55"

/** Curve from one box edge to the next, leaving and arriving level. */
const link = (x1: number, y1: number, x2: number, y2: number) =>
  `M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`

/** Full service names, shown when a logo is hovered or tapped. */
const SERVICE: Partial<Record<LogoName, string>> = {
  "thesvg:aws": "Amazon Web Services",
  "thesvg:azure-ai-foundry": "Azure AI Foundry",
  "thesvg:google-cloud": "Google Cloud",
  "thesvg:microsoft-azure": "Microsoft Azure",
  "thesvg:vertexai-google": "Vertex AI",
  "logos:aws-athena": "Amazon Athena",
  "logos:aws-bedrock": "Amazon Bedrock",
  "logos:aws-cloudwatch": "Amazon CloudWatch",
  "logos:aws-cloudfront": "Amazon CloudFront",
  "logos:aws-elb": "Application Load Balancer",
  "logos:aws-eventbridge": "Amazon EventBridge",
  "logos:aws-fargate": "Amazon ECS on AWS Fargate",
  "logos:aws-iam": "AWS Identity and Access Management (IAM)",
  "logos:aws-kms": "AWS Key Management Service (KMS)",
  "logos:aws-lambda": "AWS Lambda",
  "logos:aws-s3": "Amazon S3",
  "logos:aws-secrets-manager": "AWS Secrets Manager",
  "logos:aws-sns": "Amazon Simple Notification Service (SNS)",
  "logos:aws-sqs": "Amazon Simple Queue Service (SQS)",
  pi: "Pi Durable, by Earendil",
}

/** Marks an element as a hover target; the diagram's one label reads these and draws above the logo. */
const tipFor = (name: LogoName, x: number, y: number, size: number, label = SERVICE[name]) =>
  label ? { "data-tip": label, "data-tip-x": x + size / 2, "data-tip-y": y } : {}

function SvgLogo({
  name,
  x,
  y,
  size,
  label,
  pad = 4,
}: {
  name: LogoName
  x: number
  y: number
  size: number
  label?: string
  pad?: number
}) {
  const icon = icons[name]
  return (
    <g {...tipFor(name, x, y, size, label)}>
      <rect
        x={x - pad}
        y={y - pad}
        width={size + pad * 2}
        height={size + pad * 2}
        fill="transparent"
      />
      <svg
        x={x}
        y={y}
        width={size}
        height={size}
        viewBox={`0 0 ${icon.width} ${icon.height}`}
        aria-hidden
        dangerouslySetInnerHTML={{ __html: icon.body }}
      />
    </g>
  )
}

/** The cloud a product belongs to, on the corner of the product's logo. */
function CloudBadge({
  name,
  cx,
  cy,
  fill,
}: {
  name: LogoName
  cx: number
  cy: number
  fill: string
}) {
  return (
    <g>
      <circle cx={cx} cy={cy} r={11.5} fill={fill} />
      <SvgLogo name={name} x={cx - 8.5} y={cy - 8.5} size={17} pad={0} />
    </g>
  )
}

/** The red square that means "you can click this", in the box's top right corner. A minus while it is open. */
function Corner({ x, y, open }: { x: number; y: number; open?: boolean }) {
  return (
    <g>
      <rect x={x - 18} y={y} width={18} height={18} fill={RED} />
      <path
        d={`M${x - 13.5},${y + 9} H${x - 4.5}${open ? "" : ` M${x - 9},${y + 4.5} V${y + 13.5}`}`}
        stroke="#fff"
        strokeWidth={1.75}
      />
    </g>
  )
}

interface Tip {
  label: string
  x: number
  y: number
}

/** Drawn last, so it sits over everything. Kept inside the picture's edges. */
function TipLabel({ label, x, y }: Tip) {
  const w = 360
  const cx = Math.min(Math.max(x, 100), W - 150)
  return (
    <foreignObject x={cx - w / 2} y={y - 44} width={w} height={40} className="pointer-events-none">
      <div className="flex h-full items-center justify-center">
        <span
          role="tooltip"
          className="whitespace-nowrap bg-hm-ink px-3 py-1 text-sm font-semibold leading-snug text-white ring-2 ring-white"
        >
          {label}
        </span>
      </div>
    </foreignObject>
  )
}

/** What Landing and Bronze each keep. Hovering either one shows it, beside the box so both stay in view. */
const FILES_NOTE = [
  "The original files go to Landing, exactly as the provider sent them (some are JSON, Azure and Bedrock are Parquet).",
  "Bronze holds this same data, still in the provider's own units and names, but the format is standardized into Iceberg with Zstd compression.",
  "When something changes, Landing keeps both versions but Bronze only shows the latest version.",
]
type NoteId = "landing" | "bronze"
function FilesNote({ id }: { id: NoteId }) {
  const at =
    id === "landing"
      ? { x: LANDING.x - 14 - 340, y: LANDING.top, width: 340 }
      : { x: LAKE.x + LAKE.w + 14, y: TIER_Y.bronze - 29, width: W - LAKE.x - LAKE.w - 16 }
  return (
    <foreignObject {...at} height={380} className="pointer-events-none">
      <div
        role="tooltip"
        className="space-y-2 border-2 border-hm-ink bg-white p-3 text-[15px] leading-snug text-hm-ink"
      >
        {FILES_NOTE.map((t) => (
          <p key={t}>{t}</p>
        ))}
      </div>
    </foreignObject>
  )
}

function Box({
  x,
  y,
  w,
  h,
  logo,
  cloud,
  title,
  sub,
  fill = "#fff",
  dark,
}: {
  x: number
  y: number
  w: number
  h: number
  logo?: LogoName
  cloud?: LogoName
  title: string
  sub?: string
  fill?: string
  dark?: boolean
}) {
  const tx = logo ? x + 56 : x + 16
  return (
    <g {...(logo && !cloud ? tipFor(logo, x + 13, y - 16, 32) : {})}>
      <rect x={x} y={y - h / 2} width={w} height={h} fill={fill} />
      {logo && <SvgLogo name={logo} x={cloud ? x + 9 : x + 13} y={y - 16} size={32} />}
      {cloud && <CloudBadge name={cloud} cx={x + 40} cy={y + 14} fill="#ebe6df" />}
      <text
        x={tx}
        y={sub ? y - 4 : y + 6}
        fontSize={16}
        fontWeight={600}
        fill={dark ? "#fff" : INK}
      >
        {title}
      </text>
      {sub && (
        <text x={tx} y={y + 17} fontSize={14} fill={dark ? "#ffffffcc" : GREY}>
          {sub}
        </text>
      )}
    </g>
  )
}

const REPORTS: { ids: ChannelId[]; y: number; logo: LogoName; title: string; sub: string }[] = [
  {
    ids: ["openai"],
    y: ROW.openai,
    logo: "logos:openai-icon",
    title: "Costs + Usage APIs",
    sub: "Dollars, tokens, requests",
  },
  {
    ids: ["anthropic"],
    y: ROW.anthropic,
    logo: "thesvg:anthropic",
    title: "Cost + Usage APIs",
    sub: "Dollars, tokens, requests",
  },
  {
    ids: ["gemini", "vertex"],
    y: GOOGLE,
    logo: "si:googlebigquery",
    title: "Billing export",
    sub: "Into BigQuery",
  },
  {
    ids: ["azure-openai"],
    y: ROW["azure-openai"],
    logo: "thesvg:microsoft-azure",
    title: "Daily cost export",
    sub: "Blob Storage + Event Grid",
  },
  {
    ids: ["bedrock"],
    y: ROW.bedrock,
    logo: "logos:aws-s3",
    title: "Cost and Usage Report",
    sub: "Written straight to Landing",
  },
]
const COLLECTORS: { ids: ChannelId[]; y: number; title: FunctionId; sub: string }[] = [
  { ids: ["openai"], y: ROW.openai, title: "collect-openai", sub: "Every 5 minutes" },
  { ids: ["anthropic"], y: ROW.anthropic, title: "collect-anthropic", sub: "Every 5 minutes" },
  { ids: ["gemini", "vertex"], y: GOOGLE, title: "collect-gcp", sub: "Every 5 minutes" },
  {
    ids: ["azure-openai"],
    y: ROW["azure-openai"],
    title: "load-azure-focus",
    sub: "On arrival + hourly",
  },
]
/** Shared by every function (collectors.py, gcp/components/billing_reader.py). */
const OPS: { name: string; logo: LogoName; x: number; label?: string }[] = [
  { name: "Provider keys", logo: "logos:aws-secrets-manager", x: 550 },
  { name: "Google access, no key", logo: "logos:aws-iam", x: 687 },
  {
    name: "One ECR image",
    logo: "logos:aws-lambda",
    x: 883,
    label: "Amazon Elastic Container Registry (ECR)",
  },
  { name: "30-day logs", logo: "logos:aws-cloudwatch", x: 1034, label: "Amazon CloudWatch Logs" },
]
/** Monthly limits per team (openai/spending.py, aws/spend_caps.py, azure/foundry.py, gcp/projects.py).
 *  Anthropic and AI Studio have no API for theirs: set by hand, recorded in infra/README.md "Spend caps". */
const LIMITS: { does: string; y: number; ids: ChannelId[]; x: number; logoY: number }[] = [
  {
    does: "Block calls",
    y: 758,
    ids: ["openai", "anthropic", "gemini", "azure-openai", "bedrock"],
    x: 130,
    logoY: 736,
  },
  { does: "Warn only", y: 811, ids: ["vertex"], x: 130, logoY: 789 },
]
const FAIL_Y = 740
const STACKS: { name: string; logo: LogoName; w: number }[] = [
  { name: "OpenAI", logo: "logos:openai-icon", w: 88 },
  { name: "Anthropic", logo: "thesvg:anthropic", w: 104 },
  { name: "Google AI Studio", logo: "thesvg:ai-studio-google", w: 146 },
  { name: "GCP", logo: "thesvg:google-cloud", w: 72 },
  { name: "Azure", logo: "thesvg:microsoft-azure", w: 80 },
  { name: "AWS", logo: "thesvg:aws", w: 72 },
  { name: "Billing", logo: "logos:aws-lambda", w: 82 },
  { name: "Dashboard", logo: "logos:aws-fargate", w: 111 },
]
const stackX = (n: number) => 344 + STACKS.slice(0, n).reduce((x, k) => x + k.w + 9, 0)
/** What a visitor passes through, in order: HTTPS, the load balancer, the one container. */
const HOSTING: LogoName[] = ["logos:aws-cloudfront", "logos:aws-elb", "logos:aws-fargate"]
/** Landing is a column, so every source has its own straight wire into it. */
const LANDING = { x: 808, w: 100, top: 99, bottom: 657 }
const LAKE = { x: 948, w: 200, line: 972 }
/** The load step sits after Landing: Bedrock's file arrives there first and starts load-aws-cur;
 *  every other Lambda writes Landing, then Bronze, in one run. */
const LOAD = { y: 99, h: 72 }
/** Bronze, Silver and Gold are Iceberg tables in one S3 Tables bucket (lake.py). */
const TABLES_BOX = { top: 187, bottom: 534 }
const TIER_Y = { bronze: 277, silver: 397, gold: 491, athena: 626 }

/** The refresh sits on the wire between Bronze and Silver. */
const REFRESH = { y: 337, h: 52 }
/** Where each function's box is, which wires it reads and writes, and which side its panel opens on. */
const FN: Record<
  FunctionId,
  { top: number; bottom: number; lines: string[]; side: "left" | "right" }
> = {
  "collect-openai": {
    top: ROW.openai - 31,
    bottom: ROW.openai + 31,
    lines: [`b-${ROW.openai}`, `c-${ROW.openai}`],
    side: "right",
  },
  "collect-anthropic": {
    top: ROW.anthropic - 31,
    bottom: ROW.anthropic + 31,
    lines: [`b-${ROW.anthropic}`, `c-${ROW.anthropic}`],
    side: "right",
  },
  "collect-gcp": {
    top: GOOGLE - 31,
    bottom: GOOGLE + 31,
    lines: [`b-${GOOGLE}`, `c-${GOOGLE}`],
    side: "right",
  },
  "load-azure-focus": {
    top: ROW["azure-openai"] - 31,
    bottom: ROW["azure-openai"] + 31,
    lines: [`b-${ROW["azure-openai"]}`, `c-${ROW["azure-openai"]}`],
    side: "right",
  },
  "collect-fx": { top: FX - 31, bottom: FX + 31, lines: ["b-fx", "c-fx"], side: "right" },
  "load-aws-cur": {
    top: LOAD.y,
    bottom: LOAD.y + LOAD.h,
    lines: ["c-cur", "d-0", "d-1"],
    side: "left",
  },
  "refresh-medallion": {
    top: REFRESH.y - REFRESH.h / 2,
    bottom: REFRESH.y + REFRESH.h / 2,
    lines: ["d-2", "d-3"],
    side: "left",
  },
}

const HINT =
  "Interactive: click a provider to trace its data, or a function or table layer to see what it does. Hover over Landing or Bronze for what they keep, or an AWS logo for its name."

export function Architecture({ onOpenTable }: { onOpenTable: (table: string) => void }) {
  const [sel, setSel] = useState<ChannelId | null>(null)
  const [layer, setLayer] = useState<LayerId | null>(null)
  const [fn, setFn] = useState<FunctionId | null>(null)
  const on = (ids?: ChannelId[]) => !sel || (ids ? ids.includes(sel) : false)
  const dim = (ids?: ChannelId[]) => cn("fade", !on(ids) && "opacity-15")
  const [tip, setTip] = useState<Tip | null>(null)
  const [note, setNote] = useState<NoteId | null>(null)
  const noteAt = (el: EventTarget) =>
    ((el as Element).closest<SVGElement>("[data-note]")?.dataset.note as NoteId | undefined) ?? null
  const showTip = (e: PointerEvent<SVGSVGElement>) => {
    const d = (e.target as Element).closest<SVGElement>("[data-tip]")?.dataset
    setTip(d?.tip ? { label: d.tip, x: Number(d.tipX), y: Number(d.tipY) } : null)
    setNote(d?.tip ? null : noteAt(e.target))
  }
  // One thing at a time: a provider's path, a layer's job, or a function's.
  const pick = (id: ChannelId) => {
    setLayer(null)
    setFn(null)
    setSel((s) => (s === id ? null : id))
  }
  const open = (id: LayerId) => {
    setSel(null)
    setFn(null)
    setLayer((l) => (l === id ? null : id))
  }

  const openFn = (id: FunctionId) => {
    setSel(null)
    setLayer(null)
    setFn((f) => (f === id ? null : id))
  }

  const everyone = CHANNELS.map((c) => c.id)
  const line = (key: string, d: string, ids?: ChannelId[]): ReactNode => {
    const hot = (sel && on(ids)) || (fn && FN[fn].lines.includes(key))
    return (
      <g key={key} className={ids ? dim(ids) : undefined}>
        <path
          d={d}
          fill="none"
          stroke={hot ? RED : INK}
          strokeWidth={hot ? 3 : 1.5}
          markerEnd={hot ? "url(#arrow)" : "url(#arrow-ink)"}
        />
        <path
          d={d}
          fill="none"
          stroke={RED}
          strokeWidth={6}
          strokeLinecap="round"
          className="flow"
        />
      </g>
    )
  }

  return (
    <div>
      {/* Stays under the menu while the diagram is on screen, so a click always shows its answer. */}
      <div className="flex items-start gap-3 bg-white py-2 text-base md:sticky md:top-14 md:z-30">
        <Tap />
        {/* Every message sits in the same cell, so the tallest one sets the height and the diagram never moves. */}
        <p className="grid pt-0.5" aria-live="polite">
          {[["hint", HINT], ...everyone.map((id) => [id, TRACES[id]])].map(([id, text]) => (
            <span key={id} className={cn("[grid-area:1/1]", id !== (sel ?? "hint") && "invisible")}>
              {text}
            </span>
          ))}
        </p>
      </div>
      <Swipe />
      <div
        className="mt-2 overflow-x-auto"
        tabIndex={0}
        role="region"
        aria-label="Architecture diagram"
        onKeyDown={(e) => e.key === "Escape" && setFn(null)}
      >
        <div className="relative min-w-[1240px]">
          <svg
            viewBox={`0 0 ${W} ${H}`}
            onPointerOver={showTip}
            onPointerLeave={(e) => {
              if (e.pointerType !== "mouse") return
              setTip(null)
              setNote(null)
            }}
            onFocus={(e) => setNote(noteAt(e.target))}
            onBlur={() => setNote(null)}
            className="block w-full font-sans"
            role="img"
            aria-label="End-to-end architecture. Six AI providers publish cost and usage reports. Lambda functions in AWS collect them into an S3 bucket. Bronze, silver and gold Apache Iceberg tables in S3 Tables are built and checked. Athena serves the dashboard, which runs on ECS Fargate and where a Pi Durable agent answers questions in natural language. Failed loads go to a dead-letter queue, which raises an alarm and an email. Airflow, on MWAA or Astronomer, is the alternative to EventBridge. The cloud side is built with Pulumi."
          >
            <defs>
              <marker
                id="arrow"
                viewBox="0 0 10 10"
                refX={9}
                refY={5}
                markerWidth={9}
                markerHeight={9}
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
                <path d="M0,0 L10,5 L0,10 Z" fill={RED} />
              </marker>
              <marker
                id="arrow-ink"
                viewBox="0 0 10 10"
                refX={9}
                refY={5}
                markerWidth={9}
                markerHeight={9}
                markerUnits="userSpaceOnUse"
                orient="auto"
              >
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
              <text key={t} x={x} y={26} fontSize={29} className="svg-title" fill={INK}>
                {t}
              </text>
            ))}

            {/* Provider groups */}
            <rect x={0} y={44} width={214} height={282} fill={SAND} />
            <text x={16} y={78} fontSize={16} fontWeight={600} fill={INK}>
              Direct LLM calls
            </text>
            <rect x={0} y={340} width={214} height={272} fill={SAND} />
            <text x={16} y={594} fontSize={16} fontWeight={600} fill={INK}>
              LLM calls through a cloud
            </text>

            {/* AWS account */}
            <rect x={530} y={44} width={636} height={798} fill={SAND} />
            <SvgLogo name="thesvg:aws" x={1102} y={44} size={44} />

            {/* The Iceberg tables */}
            <rect
              x={LAKE.x - 9}
              y={TABLES_BOX.top}
              width={LAKE.w + 18}
              height={TABLES_BOX.bottom - TABLES_BOX.top}
              fill="#fff"
            />
            <SvgLogo
              name="logos:aws-s3"
              x={LAKE.line + 14}
              y={TABLES_BOX.top + 12}
              size={34}
              label="Amazon S3 Tables"
            />
            <text
              x={LAKE.line + 56}
              y={TABLES_BOX.top + 26}
              fontSize={18}
              fontWeight={600}
              fill={INK}
            >
              S3 Tables
            </text>
            <text x={LAKE.line + 56} y={TABLES_BOX.top + 45} fontSize={14} fill={INK}>
              Apache Iceberg
            </text>

            {/* Lines, under the boxes */}
            {line("a-openai", link(204, ROW.openai, 250, ROW.openai), ["openai"])}
            {line("a-anthropic", link(204, ROW.anthropic, 250, ROW.anthropic), ["anthropic"])}
            {line("a-gemini", link(204, ROW.gemini, 250, GOOGLE), ["gemini"])}
            {line("a-vertex", link(204, ROW.vertex, 250, GOOGLE), ["vertex"])}
            {line("a-azure", link(204, ROW["azure-openai"], 250, ROW["azure-openai"]), [
              "azure-openai",
            ])}
            {line("a-bedrock", link(204, ROW.bedrock, 250, ROW.bedrock), ["bedrock"])}
            {REPORTS.filter((r) => r.y !== ROW.bedrock).map((r) =>
              line(`b-${r.y}`, `M494,${r.y} H550`, r.ids),
            )}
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
                    e.preventDefault()
                    pick(c.id)
                  }
                }}
              >
                <Box
                  x={10}
                  y={ROW[c.id]}
                  w={194}
                  h={62}
                  logo={c.logo}
                  cloud={c.cloud}
                  title={c.name}
                />
                <Corner x={204} y={ROW[c.id] - 31} />
              </g>
            ))}

            {/* Reports */}
            {REPORTS.map((r) => (
              <g key={r.y} className={dim(r.ids)}>
                <Box
                  x={250}
                  y={r.y}
                  w={244}
                  h={62}
                  logo={r.logo}
                  title={r.title}
                  sub={r.sub}
                  fill={SAND}
                />
              </g>
            ))}
            <Box
              x={250}
              y={FX}
              w={244}
              h={62}
              title="Exchange rates"
              sub="Bank of Canada, daily"
              fill={SAND}
            />

            {/* Collectors */}
            <SvgLogo name="logos:aws-eventbridge" x={550} y={57} size={30} />
            <text x={590} y={78} fontSize={16} fill={INK}>
              EventBridge starts these Lambda functions
            </text>
            {COLLECTORS.map((c) => (
              <g key={c.y} className={dim(c.ids)}>
                <Fn id={c.title} x={550} w={214} on={fn === c.title} onOpen={openFn}>
                  <Box
                    x={550}
                    y={c.y}
                    w={214}
                    h={62}
                    logo="logos:aws-lambda"
                    title={c.title}
                    sub={c.sub}
                  />
                </Fn>
              </g>
            ))}
            <Fn id="collect-fx" x={550} w={214} on={fn === "collect-fx"} onOpen={openFn}>
              <Box
                x={550}
                y={FX}
                w={214}
                h={62}
                logo="logos:aws-lambda"
                title="collect-fx"
                sub="Every hour"
              />
            </Fn>

            {/* The lake */}
            <g data-note="landing" tabIndex={0} aria-label={FILES_NOTE.join(" ")}>
              <rect
                x={LANDING.x}
                y={LANDING.top}
                width={LANDING.w}
                height={LANDING.bottom - LANDING.top}
                fill="#fff"
              />
              <SvgLogo name="logos:aws-s3" x={LANDING.x + 14} y={LANDING.top + 18} size={38} />
              <text
                x={LANDING.x + 14}
                y={LANDING.top + 84}
                fontSize={25}
                className="svg-title"
                fill={INK}
              >
                Landing
              </text>
              {["S3 bucket", "Original files,", "kept as sent"].map((t, i) => (
                <text
                  key={t}
                  x={LANDING.x + 14}
                  y={LANDING.top + 110 + i * 20}
                  fontSize={14}
                  fill={GREY}
                >
                  {t}
                </text>
              ))}
            </g>
            <Fn id="load-aws-cur" x={LAKE.x} w={LAKE.w} on={fn === "load-aws-cur"} onOpen={openFn}>
              <rect x={LAKE.x} y={LOAD.y} width={LAKE.w} height={LOAD.h} fill="#fff" />
              <SvgLogo name="logos:aws-lambda" x={LAKE.x + 12} y={LOAD.y + 20} size={32} />
              <text x={LAKE.x + 54} y={LOAD.y + 24} fontSize={16} fontWeight={600} fill={INK}>
                Load as rows
              </text>
              <text x={LAKE.x + 54} y={LOAD.y + 43} fontSize={14} fill={GREY}>
                Bedrock: load-aws-cur
              </text>
              <text x={LAKE.x + 54} y={LOAD.y + 61} fontSize={14} fill={GREY}>
                Others: same Lambda
              </text>
            </Fn>
            <g data-note="bronze">
              <Tier
                y={TIER_Y.bronze}
                name="Bronze"
                sub="9 tables, as sent"
                fill="#d9c3b0"
                on={layer === "bronze"}
                onOpen={() => open("bronze")}
              />
            </g>
            <Tier
              y={TIER_Y.silver}
              name="Silver"
              sub="8 tables, in US dollars"
              fill="#dcdcdc"
              on={layer === "silver"}
              onOpen={() => open("silver")}
            />
            <Tier
              y={TIER_Y.gold}
              name="Gold"
              sub="10 tables, for answers"
              fill="#ecd9a0"
              on={layer === "gold"}
              onOpen={() => open("gold")}
            />
            <Fn
              id="refresh-medallion"
              x={LAKE.line + 8}
              w={LAKE.x + LAKE.w - LAKE.line - 8}
              on={fn === "refresh-medallion"}
              onOpen={openFn}
            >
              <rect
                x={LAKE.line + 8}
                y={REFRESH.y - REFRESH.h / 2}
                width={LAKE.x + LAKE.w - LAKE.line - 8}
                height={REFRESH.h}
                fill="#fff"
              />
              <SvgLogo name="logos:aws-lambda" x={LAKE.line + 14} y={REFRESH.y - 14} size={28} />
              <text x={LAKE.line + 49} y={REFRESH.y + 3} fontSize={14} fontWeight={600} fill={INK}>
                refresh-medallion
              </text>
              <text x={LAKE.line + 49} y={REFRESH.y + 20} fontSize={14} fill={GREY}>
                Every 5 minutes
              </text>
            </Fn>
            <text x={LAKE.line + 14} y={560} fontSize={16} fontWeight={600} fill={INK}>
              Then 29 checks
            </text>
            <text x={LAKE.line + 14} y={579} fontSize={14} fill={GREY}>
              Great Expectations
            </text>
            <Box
              x={LAKE.x}
              y={TIER_Y.athena}
              w={LAKE.w}
              h={62}
              logo="logos:aws-athena"
              title="Athena"
              sub="SQL, Glue catalog"
            />

            {/* When a load fails: dashed, because no data moves here */}
            {[`M572,${FX + 41} V${FAIL_Y - 31}`, `M762,${FAIL_Y} H800`, `M950,${FAIL_Y} H990`].map(
              (d) => (
                <path
                  key={d}
                  d={d}
                  fill="none"
                  stroke={INK}
                  strokeWidth={2}
                  strokeDasharray="5 4"
                  markerEnd="url(#arrow-ink)"
                />
              ),
            )}
            <text x={586} y={691} fontSize={16} fill={INK}>
              Failed loads, after 2 retries
            </text>
            <text x={800} y={691} fontSize={16} fill={INK}>
              Also failed runs, stale data and failed checks
            </text>
            <Box
              x={550}
              y={FAIL_Y}
              w={212}
              h={62}
              logo="logos:aws-sqs"
              title="Dead-letter queue"
              sub="SQS, kept 14 days"
            />
            <Box
              x={800}
              y={FAIL_Y}
              w={150}
              h={62}
              logo="logos:aws-cloudwatch"
              title="26 alarms"
              sub="CloudWatch"
            />
            <Box
              x={990}
              y={FAIL_Y}
              w={158}
              h={62}
              logo="logos:aws-sns"
              title="Email"
              sub="SNS topic"
            />

            {/* Shared by every function */}
            {OPS.map((o) => (
              <g key={o.name} {...tipFor(o.logo, o.x, 794, 28, o.label)}>
                <SvgLogo name={o.logo} x={o.x} y={794} size={28} label={o.label} />
                <text x={o.x + 35} y={813} fontSize={14} fill={INK}>
                  {o.name}
                </text>
              </g>
            ))}

            {/* Spend limits */}
            <rect x={0} y={676} width={494} height={166} fill={SAND} />
            <text x={16} y={710} fontSize={16} fontWeight={600} fill={INK}>
              Monthly spend limits
            </text>
            {LIMITS.map((l) => (
              <g key={l.does}>
                <text x={16} y={l.y} fontSize={16} fill={INK}>
                  {l.does}
                </text>
                {l.ids.map(channel).map(({ id, logo, cloud, name }, i) => (
                  <g key={id}>
                    <SvgLogo name={logo} x={l.x + i * 60} y={l.logoY} size={34} label={name} />
                    {cloud && (
                      <CloudBadge
                        name={cloud}
                        cx={l.x + i * 60 + 32}
                        cy={l.logoY + 30}
                        fill="#fff"
                      />
                    )}
                  </g>
                ))}
              </g>
            ))}

            {/* Dashboard */}
            <rect x={1196} y={44} width={204} height={613} fill={INK} />
            <SvgLogo name="logos:nextjs-icon" x={1214} y={62} size={38} label="Next.js" />
            <SvgLogo name="logos:react" x={1266} y={62} size={38} label="React" />
            <text x={1214} y={136} fontSize={30} className="svg-title" fill="#fff">
              Dashboard
            </text>
            <text x={1214} y={157} fontSize={16} fill="#ffffffcc">
              12 views
            </text>
            <svg x={1214} y={176} width={168} height={156} viewBox="0 0 168 156" aria-hidden>
              <rect width={168} height={156} fill="#fff" />
              <image href={overview} x={-131} y={-220} width={640} height={384} />
            </svg>
            {["Total spend", "Why it moved", "Best price", "Waste"].map((q, i) => (
              <text
                key={q}
                x={1214}
                y={372 + i * 37}
                fontSize={25}
                className="svg-title"
                fill="#fff"
              >
                {q}
              </text>
            ))}
            <Box
              x={1208}
              y={549}
              w={180}
              h={62}
              logo="pi"
              title="Ask the data"
              sub="Pi Durable agent"
            />
            {HOSTING.map((h, i) => (
              <SvgLogo key={h} name={h} x={1214 + i * 38} y={593} size={28} />
            ))}
            <text x={1214} y={642} fontSize={16} fill="#ffffffcc">
              Runs on ECS Fargate
            </text>

            {/* The alternative to EventBridge and Lambda: outlined, because it is not built */}
            <rect
              x={1197}
              y={677}
              width={202}
              height={164}
              fill="none"
              stroke={INK}
              strokeWidth={2}
              strokeDasharray="5 4"
            />
            <SvgLogo name="logos:airflow-icon" x={1212} y={693} size={34} />
            <text x={1256} y={708} fontSize={16} fontWeight={600} fill={INK}>
              Or use Airflow
            </text>
            <text x={1256} y={727} fontSize={14} fill={GREY}>
              MWAA or Astronomer
            </text>
            {[
              "Runs the same steps",
              "as one DAG. I chose",
              "EventBridge to stay",
              "fully AWS-native.",
            ].map((t, i) => (
              <text key={t} x={1212} y={761 + i * 21} fontSize={14} fill={INK}>
                {t}
              </text>
            ))}

            {/* Infrastructure as code */}
            <rect x={0} y={862} width={W} height={108} fill={INK} />
            <SvgLogo name="logos:pulumi-icon" x={22} y={890} size={52} />
            <text x={88} y={912} fontSize={29} className="svg-title" fill="#fff">
              Built with Pulumi
            </text>
            <text x={88} y={936} fontSize={16} fill="#ffffffcc">
              Infrastructure as code, in Python
            </text>
            <text x={344} y={890} fontSize={16} fill="#ffffffcc">
              One registry file names every team, app, key and budget. The first seven stacks read
              it.
            </text>
            {STACKS.map((k, n) => (
              <g key={k.name}>
                <rect x={stackX(n)} y={904} width={k.w} height={48} fill="#fff" />
                <SvgLogo name={k.logo} x={stackX(n) + 8} y={919} size={18} />
                <text x={stackX(n) + 32} y={933} fontSize={14} fontWeight={600} fill={INK}>
                  {k.name}
                </text>
              </g>
            ))}
            <SvgLogo name="logos:aws-kms" x={1174} y={879} size={30} />
            <text x={1214} y={899} fontSize={16} fill="#fff">
              Encrypted state in S3
            </text>
            <rect x={1174} y={923} width={30} height={30} fill="#fff" />
            <SvgLogo name="logos:github-actions" x={1178} y={927} size={22} />
            <text x={1214} y={943} fontSize={16} fill="#fff">
              Tests on every push
            </text>

            {layer && <LayerPanel key={layer} id={layer} onOpenTable={onOpenTable} />}
            {tip && !fn && <TipLabel {...tip} />}
            {note && !fn && layer !== "bronze" && <FilesNote id={note} />}
          </svg>
          {fn && (
            <FunctionPanel key={fn} id={fn} onClose={() => setFn(null)} onOpenTable={onOpenTable} />
          )}
        </div>
      </div>
    </div>
  )
}

/** A Lambda function you can click. Its children draw the box. This adds the red square, and an outline while it is open. */
function Fn({
  id,
  x,
  w,
  on,
  onOpen,
  children,
}: {
  id: FunctionId
  x: number
  w: number
  on: boolean
  onOpen: (id: FunctionId) => void
  children: ReactNode
}) {
  const { top, bottom } = FN[id]
  return (
    <g
      role="button"
      tabIndex={0}
      aria-expanded={on}
      aria-label={`${id}: show what it does`}
      className={cn("cursor-pointer", on && "outline-none!")}
      onClick={() => onOpen(id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onOpen(id)
        }
      }}
    >
      {children}
      {on && (
        <rect
          x={x}
          y={top}
          width={w}
          height={bottom - top}
          fill="none"
          stroke={RED}
          strokeWidth={3}
        />
      )}
      <Corner x={x + w} y={top} open={on} />
    </g>
  )
}

/** What a function does, beside its box. HTML over the picture, so the text wraps and keeps its size.
 *  A box in the lower half opens its panel upwards, so it stays inside the picture. */
function FunctionPanel({
  id,
  onClose,
  onOpenTable,
}: {
  id: FunctionId
  onClose: () => void
  onOpenTable: (table: string) => void
}) {
  const f = FUNCTIONS[id]
  const { top, bottom, side } = FN[id]
  const up = top > H / 2
  const rows: [string, ReactNode][] = [
    ["Starts", f.starts],
    ["Does", f.does],
    [
      "Writes",
      f.also ??
        f.writes.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => onOpenTable(t)}
            aria-label={`See the rows of ${t}`}
            className="mr-4 inline-flex items-center gap-1 font-semibold text-hm-red hover:underline"
          >
            {t} <ArrowDown className="size-4" aria-hidden />
          </button>
        )),
    ],
    ["If it fails", f.fails],
    ["Code", f.code],
  ]
  return (
    <div
      ref={reveal}
      role="group"
      aria-label={id}
      className="absolute w-[min(400px,calc(100vw-2.5rem))] scroll-mb-4 scroll-mt-36 bg-white px-5 pb-2 pt-4 ring-3 ring-hm-red"
      style={{
        ...(side === "right"
          ? { left: `${(778 / W) * 100}%` }
          : { right: `${((W - LAKE.x + 14) / W) * 100}%` }),
        ...(up ? { bottom: `${((H - bottom) / H) * 100}%` } : { top: `${(top / H) * 100}%` }),
      }}
    >
      <div className="flex items-start justify-between gap-4">
        <h3 className="display h4">{id}</h3>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="press grid size-9 shrink-0 place-items-center hover:text-hm-red"
        >
          <X className="size-5" />
        </button>
      </div>
      <dl className="mt-2 text-base leading-snug" aria-live="polite">
        {rows.map(([name, value]) => (
          <div
            key={name}
            className="grid grid-cols-[4.75rem_1fr] gap-x-3 border-t border-hm-stone py-2.5"
          >
            <dt className="font-semibold">{name}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  )
}

function Tier({
  y,
  name,
  sub,
  fill,
  on,
  onOpen,
}: {
  y: number
  name: string
  sub: string
  fill: string
  on: boolean
  onOpen: () => void
}) {
  return (
    <g
      role="button"
      tabIndex={0}
      aria-pressed={on}
      aria-label={`${name}: show what it does`}
      className={cn("cursor-pointer", on && "outline-none!")}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault()
          onOpen()
        }
      }}
    >
      <rect
        x={LAKE.x}
        y={y - 29}
        width={LAKE.w}
        height={58}
        fill={fill}
        stroke={on ? RED : "none"}
        strokeWidth={3}
      />
      <Corner x={LAKE.x + LAKE.w} y={y - 29} open={on} />
      <text x={LAKE.x + 16} y={y - 4} fontSize={26} className="svg-title" fill={INK}>
        {name}
      </text>
      <text x={LAKE.x + 16} y={y + 17} fontSize={14} fill={INK}>
        {sub}
      </text>
    </g>
  )
}

/** What a layer does, beside it. Scrolls into view on a phone, where the diagram is wider than the screen. */
const reveal = (el: Element | null) => el?.scrollIntoView({ block: "nearest", inline: "nearest" })
function LayerPanel({ id, onOpenTable }: { id: LayerId; onOpenTable: (table: string) => void }) {
  const { title, table, rows } = LAYERS[id]
  const x = LAKE.x + LAKE.w + 14
  const h = 92 + rows.length * 49
  // Level with its layer, but never past the bottom of the dashboard.
  const y = Math.min(TIER_Y[id] - 29, LANDING.bottom - h)
  return (
    <g ref={reveal}>
      <rect x={x} y={y} width={W - x - 2} height={h} fill="#fff" stroke={RED} strokeWidth={3} />
      <g role="status">
        <text x={x + 14} y={y + 31} fontSize={18} fontWeight={600} fill={INK}>
          {title}
        </text>
        {rows.map(([from, to], i) => (
          <g key={from}>
            <text x={x + 14} y={y + 60 + i * 49} fontSize={14} fill={GREY}>
              {from}
            </text>
            <text x={x + 14} y={y + 80 + i * 49} fontSize={16} fontWeight={600} fill={INK}>
              {to}
            </text>
          </g>
        ))}
      </g>
      <a
        href="#table-rows"
        className="group"
        aria-label={`See the rows of ${table}`}
        onClick={(e) => {
          e.preventDefault()
          onOpenTable(table)
        }}
      >
        <rect x={x + 6} y={y + h - 40} width={W - x - 14} height={34} fill="#fff" />
        <text
          x={x + 14}
          y={y + h - 17}
          fontSize={16}
          fontWeight={600}
          fill={RED}
          className="group-hover:underline"
        >
          See the rows
        </text>
        <ArrowDown x={x + 108} y={y + h - 31} size={16} color={RED} aria-hidden />
      </a>
    </g>
  )
}
