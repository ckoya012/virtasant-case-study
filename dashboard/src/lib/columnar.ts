/**
 * Columnar encoding for server -> browser: strings dictionary-encoded per column, numbers
 * and booleans as plain arrays. Billing rows repeat a few strings (team, model, channel), so
 * this is several times smaller than row JSON, and parses faster.
 */
type Scalar = string | number | boolean | null;
type Column = { s: string[]; i: number[] } | { v: Scalar[] };
export type Columnar = { n: number; c: Record<string, Column> };

export function encode<T extends object>(rows: readonly T[]): Columnar {
  const first = rows[0];
  if (!first) return { n: 0, c: {} };
  const c: Record<string, Column> = {};
  for (const key of Object.keys(first)) {
    const values = rows.map((r) => (r as Record<string, Scalar>)[key] ?? null);
    if (values.every((v) => typeof v === "string" || v === null)) {
      const index = new Map<string, number>();
      const s: string[] = [];
      const i = values.map((v) => {
        const text = (v as string | null) ?? "";
        let at = index.get(text);
        if (at === undefined) {
          at = s.length;
          index.set(text, at);
          s.push(text);
        }
        return at;
      });
      c[key] = { s, i };
    } else c[key] = { v: values };
  }
  return { n: rows.length, c };
}

export function decode<T>(data: Columnar): T[] {
  const keys = Object.keys(data.c);
  const out = new Array<Record<string, Scalar>>(data.n);
  for (let r = 0; r < data.n; r++) {
    const row: Record<string, Scalar> = {};
    for (const key of keys) {
      const col = data.c[key] as Column;
      row[key] = "s" in col ? (col.s[col.i[r] as number] as string) : (col.v[r] ?? null);
    }
    out[r] = row;
  }
  return out as T[];
}
