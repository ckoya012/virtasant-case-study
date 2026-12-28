import { type Columnar, decode, encode } from "./columnar"
import { addDays } from "./filters"
import type { Dataset } from "./types"

/**
 * The dataset cut into parts, newest first, one JSON line each, so that the browser can show the
 * default views from the first line while two years of history are still on their way. The first part
 * holds every table, but only the last days of the daily ones; each later part, an older block of
 * days. Small parts also keep the browser responsive: it parses and decodes them one by one.
 */
const DAILY = ["spend", "usage", "unit", "recon"] as const
type Daily = (typeof DAILY)[number]
type Table = Exclude<keyof Dataset, "loadedAt" | "firstDay" | "error">

/** Two whole months: the last 30 days and the 30 before them, or a month to date and as much before. */
export const PART_DAYS = 62

interface FirstPart {
  loadedAt: string
  firstDay: string
  /** The first day of this part: a window that starts earlier needs the history. */
  since: string
  tables: Record<Table, Columnar>
}
interface OlderPart {
  tables: Record<Daily, Columnar>
}

/** The last days of a dataset, enough for windows that start on `since` or later. */
export type Recent = Dataset & { since: string }

export function split(data: Dataset): string[] {
  const { loadedAt, firstDay, error: _error, ...tables } = data
  const latest = data.spend.at(-1)?.d ?? ""
  const block = (from: string, before?: string) =>
    Object.fromEntries(
      DAILY.map((t) => {
        const rows: { d: string }[] = data[t]
        return [
          t,
          encode(rows.filter((r) => r.d >= from && (before === undefined || r.d < before))),
        ]
      }),
    ) as Record<Daily, Columnar>

  let from = latest && addDays(latest, 1 - PART_DAYS)
  const rest = Object.fromEntries(
    Object.entries(tables).map(([t, rows]) => [t, encode(rows as object[])]),
  )
  const first = { loadedAt, firstDay, since: from, tables: { ...rest, ...block(from) } }
  const parts: (FirstPart | OlderPart)[] = [first as FirstPart]
  // Each daily table is in day order, so its oldest day is its first row's.
  const oldest = DAILY.map((t) => data[t][0]?.d ?? from).sort()[0] as string
  while (oldest < from) {
    const before = from
    from = addDays(from, -PART_DAYS)
    parts.push({ tables: block(from, before) })
  }
  return parts.map((p) => JSON.stringify(p))
}

export function readFirst(line: string): Recent {
  const { tables, ...head } = JSON.parse(line) as FirstPart
  const rows = Object.fromEntries(Object.entries(tables).map(([t, c]) => [t, decode(c)]))
  return { ...head, ...rows } as Recent
}

export type Older = Pick<Dataset, Daily>
export function readOlder(line: string): Older {
  const { tables } = JSON.parse(line) as OlderPart
  return Object.fromEntries(DAILY.map((t) => [t, decode(tables[t])])) as unknown as Older
}

/** The whole dataset, in day order again. `older` is as it came: newest part first. */
export function join(recent: Recent, older: readonly Older[]): Dataset {
  const oldestFirst = [...older].reverse()
  const whole = <T>(rows: T[], of: (p: Older) => T[]) => [...oldestFirst.map(of), rows].flat()
  return {
    ...recent,
    spend: whole(recent.spend, (p) => p.spend),
    usage: whole(recent.usage, (p) => p.usage),
    unit: whole(recent.unit, (p) => p.unit),
    recon: whole(recent.recon, (p) => p.recon),
  }
}
