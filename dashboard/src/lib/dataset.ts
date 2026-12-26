import "server-only";

import { createHash } from "node:crypto";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { loadGold } from "./gold";
import { split } from "./parts";
import type { Dataset } from "./types";

/** One gold load, ready to send: its parts as JSON lines, compressed once rather than on every request. */
export interface Packed {
  /** Changes only when a table does, so a reload of unchanged data downloads nothing. */
  etag: string;
  gzip: Buffer;
}

const TTL_MS = Number(process.env.GOLD_CACHE_TTL_MS ?? 120_000);

async function pack(data: Dataset): Promise<Packed> {
  const body = split(data).join("\n");
  // The load's own time is left out of the version: the same tables read again are the same version.
  const version = createHash("sha256").update(body.replace(JSON.stringify(data.loadedAt), ""));
  return {
    etag: `"${version.digest("base64url")}"`,
    gzip: await promisify(gzip)(body), // off the event loop, which is streaming chat answers meanwhile
  };
}

/**
 * The last load, kept per process. Gold changes at most every 5 minutes; after the first load,
 * requests are served from memory while one background refresh runs (stale-while-revalidate).
 * On globalThis, because Next bundles each route separately and would duplicate module state.
 */
type Cache = { packed: Packed | null; at: number; inflight: Promise<Packed> | null };
const shared = globalThis as { __heliasGold?: Cache };
shared.__heliasGold ??= { packed: null, at: 0, inflight: null };
const cache = shared.__heliasGold;

function refresh(): Promise<Packed> {
  cache.inflight ??= loadGold()
    .then(pack)
    .then((packed) => {
      cache.packed = packed;
      cache.at = Date.now();
      return packed;
    })
    .finally(() => {
      cache.inflight = null;
    });
  return cache.inflight;
}

/** The dataset for the browser. Throws if there is none yet and Athena fails. */
export async function packedDataset(): Promise<Packed> {
  if (!cache.packed) return refresh();
  if (Date.now() - cache.at > TTL_MS) refresh().catch(() => {});
  return cache.packed;
}
