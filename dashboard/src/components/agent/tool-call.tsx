"use client"

import {
  BookOpenIcon,
  DatabaseIcon,
  LayersIcon,
  type LucideIcon,
  SearchIcon,
  Table2Icon,
} from "lucide-react"
import { CodeBlock, CodeBlockContent, CodeBlockLine } from "@/components/ui/code-block"
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
} from "@/components/ui/trace"
import { useHighlightedCode } from "@/hooks/use-highlighted-code"
import type { ToolDetails } from "@/lib/agent/catalog"
import { prettySql } from "@/lib/agent/sql"

export type ToolState = "input-streaming" | "input-available" | "output-available" | "output-error"
export interface ToolView {
  toolCallId: string
  name: string
  state: ToolState
  input: Record<string, unknown> | undefined
  details: ToolDetails | undefined
  errorText?: string
}

const KIND: Record<string, { icon: LucideIcon; running: (i: Record<string, unknown>) => string }> =
  {
    helias_sql: {
      icon: DatabaseIcon,
      running: (i) => `Running SQL${i.purpose ? `: ${i.purpose}` : ""}`,
    },
    helias_search: { icon: SearchIcon, running: (i) => `Looking up “${i.query ?? "…"}”` },
    helias_docs: { icon: BookOpenIcon, running: (i) => `Reading about “${i.query ?? "…"}”` },
    helias_schema: {
      icon: Table2Icon,
      running: (i) => `Reading the schema of ${i.table ?? "a table"}`,
    },
    helias_tables: { icon: LayersIcon, running: () => "Listing the tables" },
  }

/**
 * A SQL statement, highlighted (Code Block). While the model is still writing it, it streams as
 * written; once complete (`pretty`) it is formatted, so a long one-line query reads clause by clause.
 */
export function Sql({
  code,
  size = "sm",
  pretty = true,
}: {
  code: string
  size?: "sm" | "default"
  pretty?: boolean
}) {
  const lines = useHighlightedCode(pretty ? prettySql(code) : code, "sql")
  return (
    <CodeBlock size={size}>
      <CodeBlockContent wrap className="max-h-80">
        {lines.map((line, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: lines are positional; the SQL only grows
          <CodeBlockLine key={i}>{line}</CodeBlockLine>
        ))}
      </CodeBlockContent>
    </CodeBlock>
  )
}

function Result({ d }: { d: ToolDetails }) {
  const rows = d.rows ?? []
  const cols = d.columns ?? []
  return (
    <div className="mt-2 overflow-hidden rounded-lg border border-border">
      <div className="max-h-56 overflow-auto">
        <table className="w-full text-xs tabular-nums">
          <thead className="sticky top-0 bg-muted">
            <tr>
              {cols.map((c) => (
                <th key={c} className="px-2 py-1.5 text-left font-medium text-muted-foreground">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, 25).map((r, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a query's rows are positional
              <tr key={i} className="border-t border-border">
                {r.map((v, j) => (
                  <td
                    key={cols[j] ?? j}
                    className={typeof v === "number" ? "px-2 py-1 text-right" : "px-2 py-1"}
                  >
                    {v === null ? <span className="text-muted-foreground">∅</span> : String(v)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="border-t border-border bg-muted/40 px-2 py-1 text-[12px] text-muted-foreground">
        {d.rowCount} row{d.rowCount === 1 ? "" : "s"}
        {d.truncated ? " (first 200 returned)" : rows.length > 25 ? " (first 25 shown)" : ""} ·{" "}
        {d.ms} ms · {d.tables?.join(", ") || "snapshot"}
        {d.cite ? ` · cited as [${d.cite}]` : ""}
      </div>
    </div>
  )
}

/**
 * Tool (AI Elements): one helias call from input to output. SQL shows as it is written and while
 * it runs, then its result; lookups show what they found.
 */
export function ToolCall({ tool, draft }: { tool: ToolView; draft?: Record<string, unknown> }) {
  const kind = KIND[tool.name] ?? { icon: LayersIcon, running: () => tool.name }
  const Icon = kind.icon
  const input = (tool.state === "input-streaming" ? draft : tool.input) ?? {}
  const d = tool.details
  const running = tool.state === "input-streaming" || tool.state === "input-available"
  const status = tool.state === "output-error" ? "error" : running ? "running" : undefined
  const title =
    tool.state === "input-streaming" && tool.name === "helias_sql"
      ? "Writing SQL…"
      : running
        ? kind.running(input)
        : tool.state === "output-error"
          ? `${kind.running(input).replace(/^Running|^Looking|^Reading|^Listing/, "Failed:")}`
          : (d?.title ?? kind.running(input))
  const sql = typeof input.sql === "string" ? input.sql : d?.sql
  const hasBody =
    tool.name === "helias_sql" ||
    (d?.matches?.length ?? 0) > 0 ||
    (d?.passages?.length ?? 0) > 0 ||
    !!tool.errorText

  const line = (
    <TraceLine status={status}>
      <TraceIcon>
        <Icon />
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
      {d?.cite && !running && <TraceDescription>[{d.cite}]</TraceDescription>}
    </TraceLine>
  )
  if (!hasBody) return <Trace>{line}</Trace>
  return (
    <Trace>
      <TraceCollapsible defaultOpen={tool.name === "helias_sql"}>
        <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
        <TraceCollapsibleContent>
          {sql && <Sql code={sql} pretty={tool.state !== "input-streaming"} />}
          {tool.name === "helias_sql" && d?.columns && <Result d={d} />}
          {tool.errorText && <p className="mt-1 text-xs text-destructive">{tool.errorText}</p>}
          {d?.matches && d.matches.length > 0 && (
            <ul className="flex flex-wrap gap-1.5 pt-1">
              {d.matches.slice(0, 8).map((m) => (
                <li
                  key={`${m.col}=${m.value}`}
                  className="rounded-md bg-muted px-1.5 py-0.5 text-xs"
                >
                  <span className="text-muted-foreground">{m.col} =</span> {m.value}
                </li>
              ))}
            </ul>
          )}
          {d?.passages && d.passages.length > 0 && (
            <ul className="space-y-0.5 pt-1 text-xs text-muted-foreground">
              {d.passages.map((p) => (
                <li key={p.id}>{p.heading}</li>
              ))}
            </ul>
          )}
        </TraceCollapsibleContent>
      </TraceCollapsible>
    </Trace>
  )
}
