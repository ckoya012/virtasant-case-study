/**
 * Columnar encoding for server -> browser. Billing rows repeat a few strings (team, model, channel)
 * and many columns follow from another one (the month from the day, a model's family from the model),
 * so this is a fraction of the size of row JSON, and lossless. A column is one of:
 *   { k }          the same value on every row
 *   { s, i }       strings: a dictionary, and each row's index in it
 *   { s, by }      strings that follow from dictionary column `by`: s[index of `by`]
 *   { v }          anything else, as is
 *   { like, at, v} the same as column `like`, but for the rows in `at` (list price is mostly billed price)
 */
type Scalar = string | number | boolean | null;
type Dict = { s: string[]; i: number[] };
type Column =
  | { k: Scalar }
  | Dict
  | { s: string[]; by: string }
  | { v: Scalar[] }
  | { like: string; at: number[]; v: Scalar[] };
export type Columnar = { n: number; c: Record<string, Column> };

function dictionary(values: readonly string[]): Dict {
  const index = new Map<string, number>();
  const s: string[] = [];
  const i = values.map((text) => {
    let at = index.get(text);
    if (at === undefined) {
      at = s.length;
      index.set(text, at);
      s.push(text);
    }
    return at;
  });
  return { s, i };
}

/** `values` by `parent`'s dictionary index, if each of its entries always comes with the same value. */
function following(values: readonly string[], parent: Dict): string[] | null {
  const s: string[] = [];
  for (let r = 0; r < values.length; r++) {
    const p = parent.i[r] as number;
    if (s[p] === undefined) s[p] = values[r] as string;
    else if (s[p] !== values[r]) return null;
  }
  return s;
}

/** The rows where two columns differ, unless that is more than a quarter of them. */
function differences(values: readonly Scalar[], other: readonly Scalar[]): number[] | null {
  const at: number[] = [];
  for (let r = 0; r < values.length; r++) {
    if (values[r] !== other[r]) at.push(r);
    if (at.length > values.length / 4) return null;
  }
  return at;
}

function encodeColumn(
  values: Scalar[],
  dicts: Record<string, Dict>,
  plain: Record<string, Scalar[]>,
): Column {
  if (values.every((v) => v === values[0])) return { k: values[0] ?? null };
  if (values.every((v) => typeof v === "string")) {
    for (const [by, parent] of Object.entries(dicts)) {
      const s = following(values, parent);
      if (s) return { s, by };
    }
    return dictionary(values);
  }
  for (const [like, other] of Object.entries(plain)) {
    const at = differences(values, other);
    if (at) return { like, at, v: at.map((r) => values[r] ?? null) };
  }
  return { v: values };
}

export function encode<T extends object>(rows: readonly T[]): Columnar {
  const first = rows[0];
  if (!first) return { n: 0, c: {} };
  const c: Record<string, Column> = {};
  const dicts: Record<string, Dict> = {};
  const plain: Record<string, Scalar[]> = {};
  for (const key of Object.keys(first)) {
    const values = rows.map((r) => (r as Record<string, Scalar>)[key] ?? null);
    const col = encodeColumn(values, dicts, plain);
    if ("i" in col) dicts[key] = col;
    else if ("v" in col && !("like" in col)) plain[key] = col.v;
    c[key] = col;
  }
  return { n: rows.length, c };
}

function valuesOf(data: Columnar, key: string): Scalar[] {
  const col = data.c[key] as Column;
  if ("k" in col) return new Array<Scalar>(data.n).fill(col.k);
  if ("by" in col) return (data.c[col.by] as Dict).i.map((x) => col.s[x] as string);
  if ("i" in col) return col.i.map((x) => col.s[x] as string);
  if (!("like" in col)) return col.v;
  const out = valuesOf(data, col.like).slice();
  col.at.forEach((r, j) => {
    out[r] = col.v[j] ?? null;
  });
  return out;
}

export function decode<T>(data: Columnar): T[] {
  const keys = Object.keys(data.c);
  const columns = keys.map((k) => valuesOf(data, k));
  // Each row starts as a copy of the first: rows made in one step, with every key in place, take a
  // third of the time of rows grown key by key, and are quicker to read afterwards.
  const shape = Object.fromEntries(keys.map((k, j) => [k, columns[j]?.[0] ?? null]));
  const out = new Array<Record<string, Scalar>>(data.n);
  for (let r = 0; r < data.n; r++) {
    const row = { ...shape };
    for (let j = 0; j < keys.length; j++) row[keys[j] as string] = (columns[j] as Scalar[])[r] ?? null;
    out[r] = row;
  }
  return out as T[];
}
