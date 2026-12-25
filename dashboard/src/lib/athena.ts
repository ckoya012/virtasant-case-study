import "server-only";

import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  type GetQueryResultsCommandOutput,
  StartQueryExecutionCommand,
} from "@aws-sdk/client-athena";

const client = new AthenaClient({ region: process.env.AWS_REGION ?? "us-east-1" });
const WORKGROUP = process.env.ATHENA_WORKGROUP ?? "helias-billing";
const NUMERIC = new Set(["tinyint", "smallint", "integer", "bigint", "float", "real", "double", "decimal"]);

export type Value = string | number | boolean | null;
export type Row = Record<string, Value>;

/** Run one query; typed rows (Athena reports each column's type). */
export async function query(sql: string, timeoutMs = 90_000): Promise<Row[]> {
  const { QueryExecutionId: id } = await client.send(
    new StartQueryExecutionCommand({ QueryString: sql, WorkGroup: WORKGROUP }),
  );
  const deadline = Date.now() + timeoutMs;
  for (let wait = 100; ; wait = Math.min(wait * 1.5, 1000)) {
    const { QueryExecution: q } = await client.send(new GetQueryExecutionCommand({ QueryExecutionId: id }));
    const state = q?.Status?.State;
    if (state === "SUCCEEDED") break;
    if (state === "FAILED" || state === "CANCELLED")
      throw new Error(`Athena ${state}: ${q?.Status?.StateChangeReason}`);
    if (Date.now() > deadline) throw new Error(`Athena query timed out after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, wait));
  }
  const rows: Row[] = [];
  let names: string[] = [];
  let types: string[] = [];
  let token: string | undefined;
  let first = true;
  do {
    const page: GetQueryResultsCommandOutput = await client.send(
      new GetQueryResultsCommand({ QueryExecutionId: id, NextToken: token, MaxResults: 1000 }),
    );
    if (first) {
      const info = page.ResultSet?.ResultSetMetadata?.ColumnInfo ?? [];
      names = info.map((c) => c.Name ?? "");
      types = info.map((c) => (c.Type ?? "varchar").toLowerCase());
    }
    for (const r of (page.ResultSet?.Rows ?? []).slice(first ? 1 : 0)) {
      const row: Row = {};
      r.Data?.forEach((cell, i) => {
        const v = cell.VarCharValue;
        const t = types[i] as string;
        row[names[i] as string] =
          v === undefined ? null : NUMERIC.has(t) ? Number(v) : t === "boolean" ? v === "true" : v;
      });
      rows.push(row);
    }
    first = false;
    token = page.NextToken;
  } while (token);
  return rows;
}
