import { describe, expect, test } from "bun:test";
import { decode, encode } from "./columnar";

const roundTrip = <T extends object>(rows: T[]) => decode<T>(JSON.parse(JSON.stringify(encode(rows))));

const rows = Array.from({ length: 40 }, (_, i) => ({
  d: `2026-01-${String(1 + (i % 28)).padStart(2, "0")}`,
  month: "2026-01-01",
  model: ["opus", "sonnet", "gpt"][i % 3] as string,
  vendor: ["anthropic", "anthropic", "openai"][i % 3] as string,
  team: ["a", "b", "", "c", "d"][i % 5] as string,
  retired: i % 7 === 0,
  usd: i / 3,
  listUsd: i === 5 ? 99.5 : i / 3,
  deltaPct: i % 4 ? i * 0.1 : null,
  none: null,
}));

describe("columnar", () => {
  test("gives back exactly the rows it was given", () => {
    expect(roundTrip(rows)).toEqual(rows);
    expect(roundTrip([])).toEqual([]);
    expect(roundTrip(rows.slice(0, 1))).toEqual(rows.slice(0, 1));
  });

  test("stores a column that follows from another one once", () => {
    const { c } = encode(rows);
    expect(c.month).toEqual({ k: "2026-01-01" });
    expect(c.vendor).toEqual({ by: "model", s: ["anthropic", "anthropic", "openai"] });
    expect(c.listUsd).toEqual({ like: "usd", at: [5], v: [99.5] });
  });

  test("keeps strings mixed with nulls apart from empty strings", () => {
    const mixed = [{ at: "x" }, { at: null }, { at: "" }];
    expect(roundTrip(mixed)).toEqual(mixed);
  });

  test("does not share one row's values with another", () => {
    const [a, b] = roundTrip(rows);
    if (a) a.usd = -1;
    expect(b?.usd).toBe(1 / 3);
  });
});
