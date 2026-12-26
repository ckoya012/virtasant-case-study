import { expect, mock, test } from "bun:test";
import { gunzipSync } from "node:zlib";
import { readFirst } from "@/lib/parts";

/** Gold, stood in for: what a load returns next, and how many there have been. */
const gold = { usd: 1 as number | Error, loads: 0 };
mock.module("server-only", () => ({}));
mock.module("@/lib/gold", () => ({
  loadGold: async () => {
    gold.loads += 1;
    if (gold.usd instanceof Error) throw gold.usd;
    const day = "2026-01-01";
    const daily = { spend: [{ d: day, usd: gold.usd }], usage: [], unit: [], recon: [] };
    return { loadedAt: `load ${gold.loads}`, firstDay: day, ...daily };
  },
}));
process.env.GOLD_CACHE_TTL_MS = "-1"; // every request finds the last load too old
const { GET } = await import("./route");

const get = (headers: Record<string, string> = {}) =>
  GET(new Request("http://localhost/api/data", { headers }));
const settled = () => new Promise((done) => setTimeout(done, 100));

test("a failed first load is an error, never kept, and the next request tries again", async () => {
  gold.usd = new Error("Athena is away");
  const res = await get();
  expect(res.status).toBe(503);
  expect(res.headers.get("cache-control")).toBe("no-store");
  expect(await res.json()).toEqual({ error: "Athena is away" });
  gold.usd = 1;
  expect((await get()).status).toBe(200);
  await settled();
});

test("a gzip file of the dataset", async () => {
  const res = await get();
  expect(res.headers.get("content-type")).toBe("application/gzip");
  const [first = ""] = String(gunzipSync(await res.arrayBuffer())).split("\n");
  expect(readFirst(first).spend as unknown[]).toEqual([{ d: "2026-01-01", usd: 1 }]);
  await settled();
});

test("a browser that has this version gets a 304 until a table changes", async () => {
  const etag = (await get()).headers.get("etag") ?? "";
  await settled(); // loaded again since, with the same rows
  expect((await get({ "if-none-match": etag })).status).toBe(304);
  expect((await get({ "if-none-match": `W/${etag}` })).status).toBe(304);
  await settled();
  gold.usd = 2;
  expect((await get({ "if-none-match": etag })).status).toBe(304); // served at once, refreshed behind it
  await settled();
  const next = await get({ "if-none-match": etag });
  expect(next.status).toBe(200);
  expect(next.headers.get("etag")).not.toBe(etag);
  await settled();
});

test("a refresh that fails keeps serving the last load", async () => {
  gold.usd = new Error("Athena is away");
  await get();
  await settled();
  expect((await get()).status).toBe(200);
});
