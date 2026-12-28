import "server-only"

import { execFile } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { promisify } from "node:util"
import { GetWebIdentityTokenCommand, STSClient } from "@aws-sdk/client-sts"
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context"
import { createModels } from "@earendil-works/pi-ai/models"
import { anthropicProvider } from "@earendil-works/pi-ai/providers/anthropic"
import { openaiProvider } from "@earendil-works/pi-ai/providers/openai"
import {
  type Conversation,
  createRegistry,
  defineExtension,
  defineTool,
  Harness,
  section,
} from "@earendil-works/pi-durable"
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node"
import { obj, opt, str } from "@earendil-works/pi-schema"
import type { ToolDetails } from "./catalog"

/**
 * The data agent: a Pi Durable harness (conversations, turns and tool calls committed to SQLite
 * before they are shown, so a restart resumes them) with one extension, helias-data. Its system
 * prompt is the helias-data skill (agent/skills/helias-data/SKILL.md); its tools are thin wrappers
 * over the helias CLI (agent/helias.ts), which queries a DuckDB snapshot of the lake.
 */
const ROOT = process.cwd() // the dashboard folder (next start runs there)
const CLI = join(ROOT, "agent", "helias.ts")
const DATA = join(ROOT, ".agent")
const BUN = process.env.HELIAS_BUN ?? "bun"
const SNAPSHOT_MAX_AGE_S = Number(process.env.HELIAS_SNAPSHOT_MAX_AGE_S ?? 900)
const run = promisify(execFile)

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }

async function helias(args: string[], timeoutMs = 30_000): Promise<Record<string, unknown>> {
  try {
    const { stdout } = await run(BUN, [CLI, ...args, "--json"], {
      cwd: ROOT,
      timeout: timeoutMs,
      maxBuffer: 32 << 20,
    })
    return JSON.parse(stdout) as Record<string, unknown>
  } catch (err) {
    const out = (err as { stdout?: string }).stdout
    if (out) {
      try {
        return JSON.parse(out) as Record<string, unknown>
      } catch {}
    }
    return { error: err instanceof Error ? err.message : String(err) }
  }
}

/** Keep the snapshot fresh: a sync at most every SNAPSHOT_MAX_AGE_S, shared by concurrent chats. */
let syncing: Promise<unknown> | null = null
export function ensureSnapshot(): Promise<unknown> {
  syncing ??= helias(["sync", "--max-age", String(SNAPSHOT_MAX_AGE_S)], 600_000).finally(() => {
    syncing = null
  })
  return syncing
}

/** Citation numbers run per answer: [1], [2]... in the order results come back. */
const citations = new Map<string, number>()
export const resetCitations = (conversationId: string) => citations.set(conversationId, 0)
const nextCitation = (conversationId: string) => {
  const n = (citations.get(conversationId) ?? 0) + 1
  citations.set(conversationId, n)
  return n
}

const text = (s: string) => [{ type: "text" as const, text: s }]
const mdTable = (columns: string[], rows: Json[][]) =>
  [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.map((v) => (v === null ? "∅" : String(v))).join(" | ")} |`),
  ].join("\n")

const sqlTool = defineTool({
  name: "helias_sql",
  description:
    "Run one read-only DuckDB query (SELECT or WITH) over the lake snapshot: gold.* aggregates and silver.* lines. Returns up to 200 rows and a citation number.",
  parameters: obj({
    sql: str({ description: "One read-only DuckDB SQL statement" }),
    purpose: str({ description: "What this query answers, in a few words" }),
  }),
  replay: "safe",
  async execute(args, api) {
    const r = await helias(["sql", args.sql])
    if (r.error) {
      const details: ToolDetails = {
        kind: "sql",
        title: args.purpose,
        sql: args.sql,
        error: String(r.error),
      }
      return {
        isError: true,
        output: text(`Query failed: ${r.error}`),
        details: details as unknown as Json,
      }
    }
    const cite = nextCitation(String(api.conversationId))
    const columns = r.columns as string[]
    const rows = r.rows as Json[][]
    const details: ToolDetails = {
      cite,
      kind: "sql",
      title: args.purpose,
      sql: String(r.sql),
      columns,
      rows: rows as ToolDetails["rows"],
      rowCount: Number(r.row_count),
      truncated: Boolean(r.truncated),
      ms: Number(r.ms),
      tables: r.tables as string[],
    }
    const note = `${r.row_count} row(s)${r.truncated ? " (first 200 shown)" : ""} from ${(r.tables as string[]).join(", ") || "the snapshot"}. Cite as [${cite}].`
    return {
      output: text(`${mdTable(columns, rows)}\n\n${note}`),
      details: details as unknown as Json,
    }
  },
})

const searchTool = defineTool({
  name: "helias_search",
  description:
    "Find the stored values for names people use (teams, apps, departments, cost centers, models, channels), fuzzy, ranked, with each value's total spend; plus related definitions.",
  parameters: obj({
    query: str({ description: "The words as the person wrote them, e.g. 'care bot'" }),
  }),
  replay: "safe",
  async execute(args) {
    const r = await helias(["search", args.query])
    if (r.error) return { isError: true, output: text(String(r.error)) }
    const matches = (r.matches ?? []) as { col: string; value: string; spend_usd: number | null }[]
    const passages = (r.passages ?? []) as { id: string; heading: string; text: string }[]
    const details: ToolDetails = {
      kind: "search",
      title: `Looked up “${args.query}”`,
      matches,
      passages,
    }
    const body = matches.length
      ? mdTable(
          ["column", "value", "spend_usd"],
          matches.map((m) => [m.col, m.value, m.spend_usd]),
        )
      : "No stored value matches."
    return {
      output: text(`${body}\n\n${passages.map((p) => `[${p.id}]\n${p.text}`).join("\n\n")}`),
      details: details as unknown as Json,
    }
  },
})

const docsTool = defineTool({
  name: "helias_docs",
  description:
    "Retrieve the data dictionary's definitions and rules (tables, columns, budgets, attribution, drivers, mock history, SQL recipes), ranked. Returns passages and a citation number.",
  parameters: obj({ query: str({ description: "The term or question, e.g. 'budget forecast'" }) }),
  replay: "safe",
  async execute(args, api) {
    const r = await helias(["docs", args.query])
    const passages = (
      Array.isArray(r) ? r : ((r as { passages?: unknown }).passages ?? r)
    ) as unknown
    const list = (Array.isArray(passages) ? passages : []) as {
      id: string
      heading: string
      text: string
    }[]
    if (!list.length) return { output: text("No passages match.") }
    const cite = nextCitation(String(api.conversationId))
    const details: ToolDetails = {
      cite,
      kind: "docs",
      title: `Read about “${args.query}”`,
      passages: list,
    }
    return {
      output: text(`${list.map((p) => `[${p.id}]\n${p.text}`).join("\n\n")}\n\nCite as [${cite}].`),
      details: details as unknown as Json,
    }
  },
})

const schemaTool = defineTool({
  name: "helias_schema",
  description:
    "Columns of one table (e.g. gold.spend_daily): types, meanings and the common values of each text column.",
  parameters: obj({ table: str({ description: "schema.table, e.g. gold.budget_monthly" }) }),
  replay: "safe",
  async execute(args) {
    const r = await helias(["schema", args.table])
    if (r.error) return { isError: true, output: text(String(r.error)) }
    const cols = r.columns as {
      column: string
      type: string
      meaning: string
      values: string[] | null
    }[]
    const details: ToolDetails = { kind: "schema", title: `Read the schema of ${args.table}` }
    return {
      output: text(
        `${r.table}: ${r.about}\ngrain: ${r.grain}\n\n${mdTable(
          ["column", "type", "meaning", "values"],
          cols.map((c) => [c.column, c.type, c.meaning, c.values?.join(", ") ?? null]),
        )}`,
      ),
      details: details as unknown as Json,
    }
  },
})

const tablesTool = defineTool({
  name: "helias_tables",
  description:
    "List the snapshot's tables with row counts and what each holds, and the snapshot's newest usage day and where mock history ends.",
  parameters: obj({ refresh: opt(str({ description: "Leave empty" })) }),
  replay: "safe",
  async execute() {
    const r = await helias(["tables"])
    if (r.error) return { isError: true, output: text(String(r.error)) }
    const t = r.tables as { table: string; rows: number; about: string }[]
    const details: ToolDetails = { kind: "tables", title: "Listed the tables" }
    return {
      output: text(
        `snapshot: ${JSON.stringify(r.snapshot)}\n\n${mdTable(
          ["table", "rows", "about"],
          t.map((x) => [x.table, x.rows, x.about]),
        )}`,
      ),
      details: details as unknown as Json,
    }
  },
})

/** The skill's instructions, without frontmatter: baked into the system prompt. */
const SKILL = readFileSync(
  join(ROOT, "agent", "skills", "helias-data", "SKILL.md"),
  "utf-8",
).replace(/^---[\s\S]*?---\n/, "")

const HeliasData = defineExtension({
  name: "helias-data",
  sections: [
    section(
      "role",
      () =>
        "You are the data agent of Helias's AI-spend dashboard. You answer questions about Helias's AI spend from its billing lake, with the helias tools.",
      { tag: false },
    ),
    section("skill", () => SKILL),
    section("today", () => `Today is ${new Date().toISOString().slice(0, 10)} (UTC).`),
  ],
  tools: [searchTool, docsTool, schemaTool, tablesTool, sqlTool],
})

/**
 * Claude credentials: an inference API key when one is set (HELIAS_AGENT_ANTHROPIC_API_KEY, or an
 * ANTHROPIC_API_KEY that isn't an Admin key, which can't call the Messages API), otherwise the
 * Helias org's Claude Developer Platform login from the ant CLI (`ant auth login`, scope
 * user:inference), refreshed by `ant auth print-credentials` and cached until shortly before it
 * expires. OpenAI reads OPENAI_API_KEY as usual.
 */
const ANT_PROFILE = process.env.HELIAS_ANT_PROFILE ?? "helias-admin"
let antToken: { value: string; until: number } | null = null
async function claudeToken(): Promise<string | undefined> {
  if (antToken && Date.now() < antToken.until) return antToken.value
  try {
    const { stdout } = await run("ant", ["auth", "print-credentials", "--profile", ANT_PROFILE], {
      timeout: 20_000,
    })
    const creds = JSON.parse(stdout) as { access_token?: string; expires_at?: number }
    if (!creds.access_token) return undefined
    const expires = (creds.expires_at ?? 0) * (String(creds.expires_at).length > 11 ? 1 : 1000)
    antToken = {
      value: creds.access_token,
      until: Math.min(expires - 120_000, Date.now() + 15 * 60_000),
    }
    return antToken.value
  } catch {
    return undefined
  }
}
const inferenceKey = () => {
  const key = process.env.HELIAS_AGENT_ANTHROPIC_API_KEY ?? process.env.ANTHROPIC_API_KEY
  return key && !key.startsWith("sk-ant-admin") ? key : undefined
}
const authContext = {
  async env(name: string): Promise<string | undefined> {
    if (name === "ANTHROPIC_API_KEY") return inferenceKey()
    if (name === "ANTHROPIC_AUTH_TOKEN") return inferenceKey() ? undefined : claudeToken()
    if (name === "ANTHROPIC_OAUTH_TOKEN") return undefined // subscription tokens: not for an app
    const v = process.env[name]
    return v?.trim() ? v : undefined
  },
  async fileExists(path: string): Promise<boolean> {
    return existsSync(path.replace(/^~/, process.env.HOME ?? "~"))
  },
}

/**
 * Keyless Claude on ECS: workload identity federation. When the task runs with the federation
 * IDs (ANTHROPIC_FEDERATION_RULE_ID etc., from infra/anthropic) it asks AWS STS for a short-lived
 * JWT (its task role is the subject, Anthropic the audience) and keeps it in
 * ANTHROPIC_IDENTITY_TOKEN_FILE; the Anthropic SDK exchanges that for a short-lived access token
 * and refreshes it itself. The JWT lives 15 minutes and is renewed every 5, so the file is never
 * stale. There is no Claude API key to store, leak or rotate.
 */
const IDENTITY = {
  audience: "https://api.anthropic.com",
  lifetimeS: 900,
  refreshMs: 5 * 60_000,
} as const
async function keepIdentityToken(): Promise<void> {
  const file = process.env.ANTHROPIC_IDENTITY_TOKEN_FILE
  if (!file || !process.env.ANTHROPIC_FEDERATION_RULE_ID) return
  const sts = new STSClient({ region: process.env.AWS_REGION ?? "us-east-1" }) // regional endpoint only
  const renew = async () => {
    try {
      const { WebIdentityToken: jwt } = await sts.send(
        new GetWebIdentityTokenCommand({
          Audience: [IDENTITY.audience],
          SigningAlgorithm: "RS256",
          DurationSeconds: IDENTITY.lifetimeS,
        }),
      )
      if (jwt) {
        // Written beside, then renamed: a reader never sees half a token.
        writeFileSync(`${file}.tmp`, jwt, { mode: 0o600 })
        renameSync(`${file}.tmp`, file)
      }
    } catch (err) {
      console.error(
        "helias agent: STS identity token refresh failed:",
        err instanceof Error ? err.message : err,
      )
    }
  }
  await renew()
  setInterval(renew, IDENTITY.refreshMs).unref()
}

type State = { harness: Harness; chats: Map<string, Conversation> }
const shared = globalThis as { __heliasAgent?: Promise<State> }

async function open(): Promise<State> {
  mkdirSync(DATA, { recursive: true })
  await keepIdentityToken()
  const models = createModels({ authContext })
  models.setProvider(anthropicProvider()) // ANTHROPIC_API_KEY
  models.setProvider(openaiProvider()) // OPENAI_API_KEY
  const registry = createRegistry()
  registry.install(HeliasData)
  const storage = await openNodeSqliteStorage(join(DATA, "sessions.sqlite"))
  const harness = await Harness.open(
    storage,
    {
      models,
      registry,
      identity: {
        attribution: {
          name: "helias-ai-spend",
          url: "https://github.com/ckoya012/virtasant-case-study",
        },
      },
      // Commit the answer being generated often, so the chat streams it word by word.
      settings: { progress: { partialIntervalMs: 50, outputIntervalMs: 100 } },
    },
    BACKGROUND_CONTEXT,
  )
  harness.resume() // finish any run the last process left mid-turn
  return { harness, chats: new Map() }
}

export function agent(): Promise<State> {
  shared.__heliasAgent ??= open()
  return shared.__heliasAgent
}

/** chat id -> durable conversation id, kept beside the sessions so a restart keeps each chat's context. */
const CHATS = join(DATA, "chats.json")
const readChats = (): Record<string, number> => {
  try {
    return JSON.parse(readFileSync(CHATS, "utf-8")) as Record<string, number>
  } catch {
    return {}
  }
}

/** The durable conversation behind a chat id, created on first use. */
export async function conversationFor(chatId: string): Promise<Conversation> {
  const { harness, chats } = await agent()
  const known = chats.get(chatId)
  if (known) return known
  const ids = readChats()
  const stored = ids[chatId]
    ? await harness.conversation(ids[chatId] as never, BACKGROUND_CONTEXT)
    : undefined
  const convo =
    stored ??
    (await harness.createConversation({ ownership: { kind: "ownerless" } }, BACKGROUND_CONTEXT))
  chats.set(chatId, convo)
  if (!stored) writeFileSync(CHATS, JSON.stringify({ ...ids, [chatId]: convo.id }))
  return convo
}
