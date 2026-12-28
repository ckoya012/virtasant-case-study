#!/usr/bin/env bun
/**
 * helias: the Helias AI-spend lake from the command line, for people and for the data agent.
 *
 *   helias sync [--max-age 600]     copy the lake's gold and silver tables into .agent/helias.duckdb
 *   helias tables                   every table, its grain and row count
 *   helias schema <table>           columns, types, meanings and common values
 *   helias search <words...>        find teams, apps, models, departments... by name (fuzzy)
 *   helias docs <words...>          definitions and rules from the data dictionary (ranked passages)
 *   helias sql "<select ...>"       run one read-only query (DuckDB SQL)
 *
 * Add --json for machine-readable output. Queries run on a local DuckDB snapshot of the lake,
 * so they take milliseconds; `sync` refreshes it from Athena. The snapshot is opened read-only,
 * with no access to files or the network, so a query can only read the lake's tables.
 */
import { createHash } from "node:crypto"
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs"
import { dirname, join } from "node:path"
import { DuckDBInstance } from "@duckdb/node-api"
import { queryCsv } from "../src/lib/athena-client"

const ROOT = dirname(new URL(import.meta.url).pathname)
const DATA = join(ROOT, "..", ".agent")
const DB = join(DATA, "helias.duckdb")
const REFERENCES = join(ROOT, "skills", "helias-data", "references")
const LAKE = `"s3tablescatalog/helias-billing"`
const MAX_ROWS = 200

/** What the snapshot holds: every gold table, and the silver lines and reference tables. */
const TABLES = [
  "gold.spend_daily",
  "gold.usage_daily",
  "gold.model_unit_cost_daily",
  "gold.spend_monthly",
  "gold.budget_monthly",
  "gold.reconciliation_daily",
  "gold.dq_results",
  "gold.pipeline_health",
  "gold.month_close",
  "gold.restatements",
  "silver.cost_line",
  "silver.usage_line",
  "silver.dim_team_env",
  "silver.dim_app",
  "silver.dim_model",
  "silver.fx_daily",
] as const

/**
 * Identifiers the snapshot never holds. The line tables carry real API key IDs, account and
 * subscription IDs, resource ARNs and file paths; the agent answers from a public link, so they are
 * dropped at sync (silver lineage is replaced by `is_mock`, the one fact the agent needs from it).
 */
const PRIVATE_COLUMNS = [
  "key_id",
  "key_name",
  "scope_id",
  "resource_id",
  "line_id",
  "bronze_row_key",
  "bronze_source",
]
const LINE_TABLES = new Set(["silver.cost_line", "silver.usage_line"])

/** Columns whose values people name in questions; `search` matches against them. */
const ENTITIES: [string, string][] = [
  ["department", "gold.spend_daily"],
  ["sub_department", "gold.spend_daily"],
  ["team", "gold.spend_daily"],
  ["team_env", "gold.spend_daily"],
  ["cost_center", "gold.spend_daily"],
  ["app_short_name", "gold.spend_daily"],
  ["app_id", "gold.spend_daily"],
  ["channel", "gold.spend_daily"],
  ["model", "gold.spend_daily"],
  ["model_family", "gold.spend_daily"],
  ["model_vendor", "gold.spend_daily"],
  ["token_type", "gold.spend_daily"],
  ["attribution", "gold.spend_daily"],
]

type Json = string | number | boolean | null | Json[] | { [k: string]: Json }
const args = process.argv.slice(2)
const json = args.includes("--json")
const positional = args.filter((a, i) => !a.startsWith("--") && !(args[i - 1] === "--max-age"))

function duckType(athena: string): string {
  const t = athena.toLowerCase()
  if (t.startsWith("varchar") || t.startsWith("char") || t === "string") return "VARCHAR"
  if (t.startsWith("timestamp")) return "VARCHAR" // "2026-12-25 16:09:48.781000 UTC": cast after load
  if (t === "date") return "DATE"
  if (t === "boolean") return "BOOLEAN"
  if (["tinyint", "smallint", "integer", "int", "bigint"].includes(t)) return "BIGINT"
  return "DOUBLE" // double, real, float, decimal
}

async function sync(maxAgeSeconds: number): Promise<Json> {
  if (existsSync(DB) && (Date.now() - statSync(DB).mtimeMs) / 1000 < maxAgeSeconds) {
    return { synced: false, reason: `snapshot is younger than ${maxAgeSeconds}s`, path: DB }
  }
  mkdirSync(DATA, { recursive: true })
  const tmp = `${DB}.${process.pid}.tmp`
  rmSync(tmp, { force: true })
  const db = await DuckDBInstance.create(tmp)
  const c = await db.connect()
  await c.run("CREATE SCHEMA gold; CREATE SCHEMA silver;")
  const counts: Record<string, number> = {}
  const t0 = Date.now()
  await Promise.all(
    TABLES.map(async (name) => {
      const { names, types, records } = await queryCsv(`SELECT * FROM ${LAKE}.${name}`, 300_000)
      const csv = join(DATA, `${name}.${process.pid}.csv`)
      const quote = (v: string | null) => (v === null ? "" : `"${v.replaceAll('"', '""')}"`)
      writeFileSync(
        csv,
        [names.join(","), ...records.map((r) => r.map((c) => quote(c.value)).join(","))].join("\n"),
      )
      const cols = names.map((n, i) => `'${n}': '${duckType(types[i] ?? "varchar")}'`).join(", ")
      const select = names
        .map((n, i) =>
          (types[i] ?? "").startsWith("timestamp")
            ? `CAST(regexp_replace("${n}", ' UTC$', '') AS TIMESTAMP) AS "${n}"`
            : `"${n}"`,
        )
        .join(", ")
      const raw = `SELECT ${select} FROM read_csv('${csv}', header = true, quote = '"', escape = '"',
           nullstr = '', allow_quoted_nulls = false, columns = {${cols}})`
      const drop = PRIVATE_COLUMNS.filter((c) => names.includes(c))
      await c.run(
        LINE_TABLES.has(name)
          ? `CREATE TABLE ${name} AS SELECT * EXCLUDE (${drop.join(", ")}), coalesce(bronze_source LIKE 'backfill/%', false) AS is_mock FROM (${raw})`
          : `CREATE TABLE ${name} AS ${raw}`,
      )
      rmSync(csv)
      counts[name] = records.length
    }),
  )
  // The entity index search reads: every value people name, with its spend for ranking.
  await c.run(
    `CREATE TABLE main.entities AS ${ENTITIES.map(
      ([col, table]) =>
        `SELECT '${col}' AS col, CAST("${col}" AS VARCHAR) AS value, sum(cost_usd) AS spend_usd FROM ${table} WHERE "${col}" IS NOT NULL GROUP BY 1, 2`,
    ).join(" UNION ALL ")}`,
  )
  await c.run(
    `CREATE TABLE main.snapshot AS SELECT now() AS synced_at, (SELECT max(usage_date) FROM gold.spend_daily) AS latest_usage_date,
       (SELECT max(usage_date) FROM silver.cost_line WHERE is_mock) AS mock_history_through`,
  )
  c.closeSync()
  db.closeSync()
  renameSync(tmp, DB)
  return { synced: true, path: DB, seconds: Math.round((Date.now() - t0) / 100) / 10, rows: counts }
}

async function open() {
  if (!existsSync(DB)) throw new Error("no snapshot yet: run `helias sync` first")
  // Read only, no files or network, settings locked: a query can read the snapshot's tables and nothing else.
  const db = await DuckDBInstance.create(DB, {
    access_mode: "READ_ONLY",
    enable_external_access: "false",
    lock_configuration: "true",
  })
  return db.connect()
}

const fmt = (v: unknown): Json => {
  if (v === null || v === undefined) return null
  if (typeof v === "bigint") return Number(v)
  // DuckDB DECIMAL values arrive as objects: read them as numbers.
  const n = typeof v === "object" && /^-?\d+(\.\d+)?$/.test(String(v)) ? Number(String(v)) : v
  if (typeof n === "number") {
    if (Number.isInteger(n)) return n
    const a = Math.abs(n)
    // Money to cents; small rates to four significant figures; float dust (1e-7 left by a sum) to 0.
    return a >= 100 ? Math.round(n * 100) / 100 : a >= 0.001 ? Number(n.toPrecision(4)) : 0
  }
  if (typeof v === "object") return String(v)
  return v as Json
}

function table(columns: string[], rows: Json[][]): string {
  const cell = (v: Json) =>
    v === null ? "∅" : String(v).replaceAll("|", "\\|").replaceAll("\n", " ")
  return [
    `| ${columns.join(" | ")} |`,
    `| ${columns.map(() => "---").join(" | ")} |`,
    ...rows.map((r) => `| ${r.map(cell).join(" | ")} |`),
  ].join("\n")
}

/** One read-only statement: SELECT, WITH, DESCRIBE, SHOW, SUMMARIZE or EXPLAIN. */
export function checkSql(sql: string): string {
  const s = sql.trim().replace(/;\s*$/, "")
  if (!/^(select|with|describe|show|summarize|explain|from)\b/i.test(s)) {
    throw new Error(
      "only read-only queries are allowed: start with SELECT, WITH, DESCRIBE, SHOW, SUMMARIZE or EXPLAIN",
    )
  }
  if (/;\s*\S/.test(s)) throw new Error("one statement at a time")
  return s
}

async function sql(text: string): Promise<{ [k: string]: Json }> {
  const statement = checkSql(text)
  const c = await open()
  const t0 = performance.now()
  const reader = await c.runAndReadAll(statement)
  const ms = Math.round(performance.now() - t0)
  const columns = reader.columnNames()
  const all = reader.getRows()
  const rows = all.slice(0, MAX_ROWS).map((r) => r.map(fmt))
  const tables = [
    ...new Set(
      [...statement.matchAll(/\b(gold|silver)\.(\w+)/gi)].map((m) =>
        `${m[1]}.${m[2]}`.toLowerCase(),
      ),
    ),
  ]
  const id = `sql:${createHash("sha1").update(statement).digest("hex").slice(0, 8)}`
  return {
    id,
    sql: statement,
    columns,
    rows,
    row_count: all.length,
    truncated: all.length > MAX_ROWS,
    ms,
    tables,
  }
}

async function tables(): Promise<Json> {
  const c = await open()
  const r = await c.runAndReadAll(
    `SELECT schema_name || '.' || table_name AS "table", estimated_size AS rows, column_count AS columns
     FROM duckdb_tables() WHERE schema_name IN ('gold', 'silver') ORDER BY 1`,
  )
  const docs = dictionary()
  const snap = (await c.runAndReadAll("SELECT * FROM main.snapshot")).getRowObjectsJson()[0] ?? {}
  return {
    snapshot: snap as Json,
    tables: r
      .getRowObjectsJson()
      .map((t) => ({ ...(t as { [k: string]: Json }), about: docs[String(t.table)]?.about ?? "" })),
  }
}

async function schema(name: string): Promise<Json> {
  const c = await open()
  const [schemaName, tableName] = name.toLowerCase().split(".")
  const cols = (
    await c.runAndReadAll(
      `SELECT column_name, data_type FROM duckdb_columns() WHERE schema_name = '${schemaName}' AND table_name = '${tableName}' ORDER BY column_index`,
    )
  ).getRowObjectsJson()
  if (!cols.length) throw new Error(`no table ${name}; run \`helias tables\``)
  const doc = dictionary()[`${schemaName}.${tableName}`]
  const out = []
  for (const col of cols) {
    const n = String(col.column_name)
    let common: Json = null
    if (col.data_type === "VARCHAR") {
      const top = (
        await c.runAndReadAll(
          `SELECT "${n}" AS v, count(*) AS n FROM ${schemaName}.${tableName} WHERE "${n}" IS NOT NULL GROUP BY 1 ORDER BY 2 DESC LIMIT 9`,
        )
      ).getRowObjectsJson()
      const distinct = Number(
        (
          await c.runAndReadAll(
            `SELECT count(DISTINCT "${n}") AS d FROM ${schemaName}.${tableName}`,
          )
        ).getRows()[0]?.[0] ?? 0,
      )
      if (distinct <= 40) common = top.map((t) => String(t.v))
    }
    out.push({
      column: n,
      type: String(col.data_type),
      meaning: doc?.columns[n] ?? "",
      values: common,
    })
  }
  return {
    table: `${schemaName}.${tableName}`,
    about: doc?.about ?? "",
    grain: doc?.grain ?? "",
    columns: out,
  }
}

async function search(words: string): Promise<Json> {
  const c = await open()
  const q = words
    .toLowerCase()
    .replace(/[^a-z0-9.]+/g, " ")
    .trim()
    .replaceAll("'", "''")
  const r = await c.runAndReadAll(
    // Words as people write them ("care bot", "Customer Care") against stored values ("care-bot",
    // "customer-care"): compare with separators removed, by containment or Jaro-Winkler similarity.
    `WITH scored AS (
       SELECT col, value, round(spend_usd, 2) AS spend_usd,
              greatest(jaro_winkler_similarity(k, '${q}'),
                       CASE WHEN contains(k, '${q}') OR contains('${q}', k) THEN 0.95 ELSE 0 END) AS score
       FROM (SELECT *, regexp_replace(lower(value), '[^a-z0-9.]+', ' ', 'g') AS k FROM main.entities WHERE length(value) > 1))
     SELECT * FROM scored WHERE score >= 0.82 ORDER BY score DESC, spend_usd DESC NULLS LAST LIMIT 15`,
  )
  const matches = r.getRowObjectsJson()
  return { query: words, matches: matches as Json, passages: retrieve(words, 3) as Json }
}

// --- the data dictionary: markdown passages in references/, ranked by BM25 ----------------

type Passage = { id: string; file: string; heading: string; text: string }
function passages(): Passage[] {
  const out: Passage[] = []
  for (const file of readdirSync(REFERENCES).filter((f) => f.endsWith(".md"))) {
    const text = readFileSync(join(REFERENCES, file), "utf-8")
    for (const block of text.split(/\n(?=#{2,3} )/)) {
      const heading = (/^#{1,3} (.+)/.exec(block)?.[1] ?? file).trim()
      const slug = heading
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
      out.push({
        id: `doc:${file.replace(/\.md$/, "")}#${slug}`,
        file,
        heading,
        text: block.trim(),
      })
    }
  }
  return out
}

const tokens = (s: string) => s.toLowerCase().match(/[a-z0-9_]+/g) ?? []

export function retrieve(query: string, k = 5): Passage[] {
  const docs = passages()
  const terms = [...new Set(tokens(query))]
  const tf = docs.map((d) => {
    const m = new Map<string, number>()
    for (const t of tokens(`${d.heading} ${d.heading} ${d.text}`)) m.set(t, (m.get(t) ?? 0) + 1)
    return m
  })
  const avg =
    tf.reduce((a, m) => a + [...m.values()].reduce((x, y) => x + y, 0), 0) / (docs.length || 1)
  const df = (t: string) => tf.filter((m) => m.has(t)).length
  const scored = docs.map((d, i) => {
    const m = tf[i] as Map<string, number>
    const len = [...m.values()].reduce((x, y) => x + y, 0)
    let s = 0
    for (const t of terms) {
      const f = m.get(t) ?? 0
      if (!f) continue
      const idf = Math.log(1 + (docs.length - df(t) + 0.5) / (df(t) + 0.5))
      s += (idf * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (len / avg)))
    }
    return { d, s }
  })
  return scored
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s)
    .slice(0, k)
    .map((x) => x.d)
}

/** tables.md parsed: per table, what it is, its grain and its column meanings. */
function dictionary(): Record<
  string,
  { about: string; grain: string; columns: Record<string, string> }
> {
  const out: Record<string, { about: string; grain: string; columns: Record<string, string> }> = {}
  const text = readFileSync(join(REFERENCES, "tables.md"), "utf-8")
  for (const block of text.split(/\n(?=## )/)) {
    const name = /^## `?([a-z_]+\.[a-z_]+)`?/.exec(block)?.[1]
    if (!name) continue
    const lines = block.split("\n").slice(1)
    const about =
      lines.find((l) => l.trim() && !l.startsWith("-") && !l.startsWith("Grain:"))?.trim() ?? ""
    const grain =
      lines
        .find((l) => l.startsWith("Grain:"))
        ?.replace("Grain:", "")
        .trim() ?? ""
    const columns: Record<string, string> = {}
    for (const l of lines) {
      const m = /^- `([a-z_]+)`[^:]*: (.+)/.exec(l)
      if (m?.[1] && m[2]) columns[m[1]] = m[2]
    }
    out[name] = { about, grain, columns }
  }
  return out
}

// --- output -----------------------------------------------------------------------------

function print(value: Json, text: () => string) {
  process.stdout.write(json ? `${JSON.stringify(value)}\n` : `${text()}\n`)
}

async function main() {
  const [command, ...rest] = positional
  const restText = rest.join(" ")
  switch (command) {
    case "sync": {
      const i = args.indexOf("--max-age")
      const r = await sync(i >= 0 ? Number(args[i + 1]) : 0)
      return print(r, () => JSON.stringify(r, null, 2))
    }
    case "tables": {
      const r = (await tables()) as { snapshot: Json; tables: { [k: string]: Json }[] }
      return print(r, () =>
        [
          `snapshot: ${JSON.stringify(r.snapshot)}`,
          table(
            ["table", "rows", "about"],
            r.tables.map((t) => [t.table ?? null, t.rows ?? null, t.about ?? null]),
          ),
        ].join("\n\n"),
      )
    }
    case "schema": {
      const r = (await schema(restText)) as {
        table: string
        about: string
        grain: string
        columns: { [k: string]: Json }[]
      }
      return print(r, () =>
        [
          `${r.table}: ${r.about}`,
          r.grain && `grain: ${r.grain}`,
          table(
            ["column", "type", "meaning", "values"],
            r.columns.map((c) => [
              c.column ?? null,
              c.type ?? null,
              c.meaning ?? null,
              Array.isArray(c.values) ? c.values.join(", ") : null,
            ]),
          ),
        ]
          .filter(Boolean)
          .join("\n"),
      )
    }
    case "search": {
      const r = (await search(restText)) as {
        matches: { [k: string]: Json }[]
        passages: Passage[]
      }
      return print(r, () =>
        [
          table(
            ["column", "value", "spend_usd", "score"],
            r.matches.map((m) => [
              m.col ?? null,
              m.value ?? null,
              m.spend_usd ?? null,
              m.score ?? null,
            ]),
          ),
          ...r.passages.map((p) => `\n[${p.id}]\n${p.text}`),
        ].join("\n"),
      )
    }
    case "docs": {
      const r = retrieve(restText)
      return print(
        r as unknown as Json,
        () => r.map((p) => `[${p.id}]\n${p.text}`).join("\n\n") || "no passages match",
      )
    }
    case "sql": {
      const r = await sql(restText)
      return print(r, () =>
        [
          table(r.columns as string[], r.rows as Json[][]),
          `${r.row_count} row(s)${r.truncated ? `, first ${MAX_ROWS} shown` : ""} · ${r.ms} ms · ${r.id}`,
        ].join("\n"),
      )
    }
    default:
      process.stdout.write(
        `${readFileSync(new URL(import.meta.url), "utf-8")
          .split("*/")[0]
          ?.replace(/^#!.*\n\/\*\*?/, "")}\n`,
      )
  }
}

if (import.meta.main) {
  main().catch((err: unknown) => {
    const message = err instanceof Error ? err.message : String(err)
    process.stdout.write(json ? `${JSON.stringify({ error: message })}\n` : `error: ${message}\n`)
    process.exit(1)
  })
}
