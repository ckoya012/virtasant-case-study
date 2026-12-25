import type { Attr, Filters } from "./filters";
import type { Dimension } from "./types";

/**
 * In-browser slicing over gold rows: plain loops over plain arrays. Tens of thousands of
 * rows take milliseconds, so every interaction re-aggregates without a round trip.
 */
type Rec = Record<string, unknown>;

/** The org columns to slice by: as of the usage day (default) or where things sit today. */
export function withAttribution<T extends object>(rows: readonly T[], attr: Attr): T[] {
  if (attr === "asof") return rows as T[];
  return rows.map((r) => {
    const x = r as Rec;
    return "curTeamEnv" in x
      ? ({ ...x, teamEnv: x.curTeamEnv, department: x.curDepartment, costCenter: x.curCostCenter } as T)
      : r;
  });
}

/** Dimension filters; a row type lacking a dimension (e.g. tokenType on usage) ignores it. */
export function matches(item: object, dims: Filters["dims"], except?: Dimension): boolean {
  const row = item as Rec;
  for (const key in dims) {
    if (key === except) continue;
    const want = dims[key as Dimension];
    if (!want?.length || !(key in row)) continue;
    if (!want.includes(String(row[key]))) return false;
  }
  return true;
}

export function slice<T extends { d: string }>(
  rows: readonly T[],
  [start, end]: [string, string],
  dims: Filters["dims"],
  except?: Dimension,
): T[] {
  const out: T[] = [];
  for (const r of rows) if (r.d >= start && r.d <= end && matches(r, dims, except)) out.push(r);
  return out;
}

export function sum<T>(rows: readonly T[], f: (r: T) => number): number {
  let total = 0;
  for (const r of rows) total += f(r);
  return total;
}

export function group<T, M extends string>(
  rows: readonly T[],
  key: (r: T) => string,
  measures: Record<M, (r: T) => number>,
): Map<string, Record<M, number>> {
  const names = Object.keys(measures) as M[];
  const out = new Map<string, Record<M, number>>();
  for (const r of rows) {
    const k = key(r);
    let acc = out.get(k);
    if (!acc) {
      acc = Object.fromEntries(names.map((m) => [m, 0])) as Record<M, number>;
      out.set(k, acc);
    }
    for (const m of names) acc[m] += measures[m](r);
  }
  return out;
}

/** Distinct values of a dimension, largest weight first (filter menus). */
export function values<T extends object>(
  rows: readonly T[],
  dim: string,
  weight: (r: T) => number,
): string[] {
  const totals = new Map<string, number>();
  for (const r of rows) {
    const v = String((r as Rec)[dim] ?? "");
    totals.set(v, (totals.get(v) ?? 0) + weight(r));
  }
  return [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([k]) => k);
}

export const change = (now: number | null, before: number | null): number | null =>
  now !== null && before ? now / before - 1 : null;

export interface FacetOption {
  value: string;
  usd: number;
  /** Selected now, but nothing in the slice has it (kept so it can be removed). */
  empty: boolean;
}

/**
 * The options for one filter, faceted: spend per value within the time window and every *other*
 * active filter, biggest first. Choosing a department therefore narrows the team list to that
 * department's teams. Selected values always stay listed.
 */
export function facet<T extends { d: string; usd: number }>(
  rows: readonly T[],
  win: [string, string],
  dims: Filters["dims"],
  dim: string,
): FacetOption[] {
  const totals = new Map<string, number>();
  for (const r of slice(rows, win, dims, dim as Dimension)) {
    const v = String((r as Rec)[dim] ?? "");
    totals.set(v, (totals.get(v) ?? 0) + r.usd);
  }
  const out: FacetOption[] = [...totals.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([value, usd]) => ({ value, usd, empty: false }));
  for (const v of dims[dim as Dimension] ?? [])
    if (!totals.has(v)) out.push({ value: v, usd: 0, empty: true });
  return out;
}
