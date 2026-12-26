import { expect, test } from "bun:test";
import { addDays, comparison, RANGES, type Range, window } from "./filters";
import { join, PART_DAYS, readFirst, readOlder, split } from "./parts";
import type { Dataset } from "./types";

/** `days` days of daily rows up to a date, and a few rows of the rest. */
function dataset(latest: string, days: number): Dataset {
  const daily = Array.from({ length: days }, (_, i) => addDays(latest, i - days + 1)).flatMap((d, i) => [
    { d, channel: "openai", usd: i },
    { d, channel: "vertex", usd: i / 3 },
  ]);
  return {
    loadedAt: "now",
    firstDay: daily[0]?.d ?? "",
    spend: daily,
    usage: daily.slice(20), // starts later than spend
    unit: [{ d: addDays(latest, -days - 100), channel: "openai", usd: 7 }, ...daily], // starts earlier
    recon: [...daily, { d: addDays(latest, 2), channel: "openai", usd: 8 }], // ends later
    monthly: [{ month: "2026-12-01", usd: 1 }],
    budget: [],
    dq: [{ check: "a" }],
    health: [{ source: "b", lastAt: null }],
    closes: [],
    restatements: [],
    mock: [],
  } as unknown as Dataset;
}
const read = (data: Dataset) => {
  const [first = "", ...older] = split(data);
  return { recent: readFirst(first), older: older.map(readOlder) };
};

test("the parts put together are the dataset, row for row", () => {
  for (const days of [0, 1, PART_DAYS - 1, PART_DAYS, PART_DAYS + 1, 725]) {
    const data = dataset("2026-12-26", days);
    if (!days) Object.assign(data, { unit: [], recon: [] });
    const { recent, older } = read(data);
    const { since: _since, ...whole } = join(recent, older) as Dataset & { since: string };
    expect(whole).toEqual(data);
  }
});

test("the first part alone has every row of the windows it is used for", () => {
  // Month to date is longest at the end of a 31-day month.
  for (const latest of ["2026-12-26", "2026-12-31", "2026-03-31", "2026-03-01"]) {
    const data = dataset(latest, 725);
    const { recent } = read(data);
    for (const range of Object.keys(RANGES) as Range[]) {
      const win = window(range, latest, data.firstDay);
      const from = [win[0], comparison(win, "prev")[0]].sort()[0] as string;
      if (from < recent.since) continue;
      expect(recent.spend.filter((r) => r.d >= from)).toEqual(data.spend.filter((r) => r.d >= from));
    }
    const fits = (r: Range) => comparison(window(r, latest, data.firstDay), "prev")[0] >= recent.since;
    expect((["7d", "30d", "mtd"] as Range[]).every(fits)).toBe(true);
    expect((["90d", "12m", "all"] as Range[]).some(fits)).toBe(false);
  }
});
