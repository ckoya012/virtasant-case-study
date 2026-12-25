import "server-only";

import { type Columnar, encode } from "./columnar";
import { liveDataset } from "./gold";
import { sampleDataset } from "./sample";
import type { Dataset, Source } from "./types";

type Tables = Omit<Dataset, "source" | "loadedAt" | "error">;
export type Payload = Pick<Dataset, "source" | "loadedAt" | "error"> & {
  tables: Record<keyof Tables, Columnar>;
};

const shared = globalThis as { __heliasSample?: Dataset };

async function dataset(source: Source): Promise<Dataset> {
  if (source === "sample") {
    shared.__heliasSample ??= sampleDataset();
    return shared.__heliasSample;
  }
  return liveDataset();
}

/** The dataset in columnar form for the browser. */
export async function payload(source: Source): Promise<Payload> {
  const { source: src, loadedAt, error, ...tables } = await dataset(source);
  const encoded = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, encode(v as object[])]));
  return { source: src, loadedAt, ...(error ? { error } : {}), tables: encoded as Payload["tables"] };
}
