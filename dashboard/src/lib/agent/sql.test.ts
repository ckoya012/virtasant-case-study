import { expect, test } from "bun:test";
import { prettySql } from "./sql";

test("a one-line query is laid out clause by clause", () => {
  const out = prettySql(
    "select model, sum(cost_usd) c from gold.spend_daily where usage_month = date '2026-11-01' group by 1",
  );
  expect(out.split("\n")[0]).toBe("SELECT");
  expect(out).toContain("\nFROM\n  gold.spend_daily\n");
  expect(out).toContain("sum(cost_usd) c");
  expect(out).toContain("DATE '2026-11-01'");
});

test("what the formatter can't parse is shown as written", () => {
  expect(prettySql("SELECT (((")).toBe("SELECT (((");
});
