import "server-only";

import { type Columnar, encode } from "./columnar";
import { lakeDataset } from "./gold";
import type { Dataset } from "./types";

type Tables = Omit<Dataset, "loadedAt" | "error">;
export type Payload = Pick<Dataset, "loadedAt" | "error"> & {
  tables: Record<keyof Tables, Columnar>;
};

/** The dataset in columnar form for the browser. */
export async function payload(): Promise<Payload> {
  const { loadedAt, error, ...tables } = await lakeDataset();
  const encoded = Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, encode(v as object[])]));
  return { loadedAt, ...(error ? { error } : {}), tables: encoded as Payload["tables"] };
}
