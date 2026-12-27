import { describe, expect, test } from "bun:test";
import { heatmap } from "./patterns";

// $1 a day for team "a" and $3 a day for team "b", over Wed 2026-07-01 → Sun 2026-08-09.
const win: [string, string] = ["2026-07-01", "2026-08-09"];
const points = Array.from({ length: 40 }, (_, i) =>
  new Date(Date.UTC(2026, 6, 1 + i)).toISOString().slice(0, 10),
).flatMap((d) => [
  { d, v: 1, key: () => "a", raw: () => "a" },
  { d, v: 3, key: () => "b", raw: () => "b" },
]);
const cell = (h: ReturnType<typeof heatmap>, row: string, col: string) =>
  h.cells.find((c) => h.rows[c[1]] === row && h.cols[c[0]] === col);

describe("heatmap follows the grain", () => {
  test("weekly: a column per calendar week, averaged over that week's days in the range", () => {
    const h = heatmap(points, win, "team", "weekday", "week");
    expect(h.cols).toEqual([
      "2026-06-29",
      "2026-07-06",
      "2026-07-13",
      "2026-07-20",
      "2026-07-27",
      "2026-08-03",
    ]);
    // The first week starts on Wednesday: 5 days in range, still $3 a day for "b".
    expect(cell(h, "b", "2026-06-29")).toEqual([0, 0, 3, 5]);
    expect(cell(h, "a", "2026-07-06")).toEqual([1, 1, 1, 7]);
  });

  test("monthly: a column per month for a dimension; month of year by year for the calendar", () => {
    expect(heatmap(points, win, "team", "monthday", "month").cols).toEqual(["2026-07", "2026-08"]);
    const cal = heatmap(points, win, "week", "weekday", "month");
    expect(cal.rows).toEqual(["2026"]);
    expect(cal.cols).toHaveLength(12);
    expect(cal.cells.map((c) => [cal.cols[c[0]], c[2], c[3]])).toEqual([
      ["07", 4, 31],
      ["08", 4, 9],
    ]);
  });

  test("daily is unchanged: weekday columns by calendar week", () => {
    const h = heatmap(points, win, "week", "weekday");
    expect(h.cols[0]).toBe("Mon");
    expect(h.rows[0]).toBe("2026-06-29");
    expect(cell(h, "2026-06-29", "Wed")).toEqual([2, 0, 4, 1]);
  });
});
