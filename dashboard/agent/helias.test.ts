import { describe, expect, test } from "bun:test"
import { checkSql, retrieve } from "./helias"

describe("checkSql: only one read-only statement reaches DuckDB", () => {
  test("reads pass, a trailing semicolon is fine", () => {
    expect(checkSql("SELECT 1;")).toBe("SELECT 1")
    expect(checkSql("  with t as (select 1) select * from t")).toStartWith("with")
  })
  test("writes and stacked statements are refused", () => {
    expect(() => checkSql("DROP TABLE gold.spend_daily")).toThrow(/read-only/)
    expect(() => checkSql("INSERT INTO gold.spend_daily VALUES (1)")).toThrow(/read-only/)
    expect(() => checkSql("SELECT 1; DROP TABLE gold.spend_daily")).toThrow(/one statement/)
  })
})

describe("retrieve: the data dictionary answers the terms people use", () => {
  const top = (q: string) => retrieve(q, 3).map((p) => p.id)
  test("budget questions find the budget rules and table", () => {
    expect(top("over budget forecast")).toContain("doc:glossary#budgets")
    expect(top("over budget forecast").some((id) => id.startsWith("doc:tables#gold-budget"))).toBe(
      true,
    )
  })
  test("why spend changed finds the drivers", () => {
    expect(top("why did spend change drivers volume price")).toContain("doc:glossary#spend-drivers")
  })
  test("mock history is explained", () => {
    expect(top("is this real data or mock history")).toContain(
      "doc:glossary#mock-history-and-real-data",
    )
  })
})
