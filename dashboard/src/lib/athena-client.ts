/** Athena access shared by the server (lib/athena.ts) and the agent's CLI (agent/helias.ts). */
import {
  AthenaClient,
  GetQueryExecutionCommand,
  GetQueryResultsCommand,
  StartQueryExecutionCommand,
} from "@aws-sdk/client-athena";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";

const region = process.env.AWS_REGION ?? "us-east-1";
const client = new AthenaClient({ region });
const s3 = new S3Client({ region });
const WORKGROUP = process.env.ATHENA_WORKGROUP ?? "helias-billing";
const NUMERIC = new Set(["tinyint", "smallint", "integer", "bigint", "float", "real", "double", "decimal"]);

export type Value = string | number | boolean | null;
export type Row = Record<string, Value>;

/**
 * Run one query; typed rows. The rows come from the CSV Athena writes to S3, in one download
 * (paging GetQueryResults 1,000 rows at a time takes minutes on two years of gold); the column
 * types come from the query's metadata.
 */
export async function query(sql: string, timeoutMs = 120_000): Promise<Row[]> {
  const { names, types, records } = await queryCsv(sql, timeoutMs);
  return records.map((rec) => {
    const row: Row = {};
    rec.forEach((cell, i) => {
      const t = types[i] ?? "varchar";
      const v = cell.value;
      row[names[i] as string] =
        v === null ? null : NUMERIC.has(t) ? Number(v) : t === "boolean" ? v === "true" : v;
    });
    return row;
  });
}

/** A query's result as Athena wrote it: column names, Athena types and the parsed CSV cells. */
export async function queryCsv(
  sql: string,
  timeoutMs = 120_000,
): Promise<{ names: string[]; types: string[]; records: { value: string | null }[][]; queryId: string }> {
  const { QueryExecutionId: id } = await client.send(
    new StartQueryExecutionCommand({ QueryString: sql, WorkGroup: WORKGROUP }),
  );
  const deadline = Date.now() + timeoutMs;
  let output = "";
  for (let wait = 100; ; wait = Math.min(wait * 1.5, 1000)) {
    const { QueryExecution: q } = await client.send(new GetQueryExecutionCommand({ QueryExecutionId: id }));
    const state = q?.Status?.State;
    if (state === "SUCCEEDED") {
      output = q?.ResultConfiguration?.OutputLocation ?? "";
      break;
    }
    if (state === "FAILED" || state === "CANCELLED")
      throw new Error(`Athena ${state}: ${q?.Status?.StateChangeReason}`);
    if (Date.now() > deadline) throw new Error(`Athena query timed out after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, wait));
  }
  const meta = await client.send(new GetQueryResultsCommand({ QueryExecutionId: id, MaxResults: 1 }));
  const info = meta.ResultSet?.ResultSetMetadata?.ColumnInfo ?? [];
  const types = info.map((c) => (c.Type ?? "varchar").toLowerCase());
  const match = /^s3:\/\/([^/]+)\/(.+)$/.exec(output);
  if (!match) throw new Error(`Athena returned no result location for ${id}`);
  const body = await s3.send(new GetObjectCommand({ Bucket: match[1], Key: match[2] }));
  const records = parseCsv(await (body.Body?.transformToString("utf-8") ?? ""));
  const names = (records.shift() ?? []).map((c) => c.value ?? "");
  return { names, types, records, queryId: id ?? "" };
}

/**
 * Athena's CSV: every value quoted ("" escapes a quote), a SQL NULL written as nothing at all.
 * The quoting is what tells an empty string ("") from a NULL, so it is kept per cell.
 */
export function parseCsv(text: string): { value: string | null }[][] {
  const rows: { value: string | null }[][] = [];
  let row: { value: string | null }[] = [];
  let i = 0;
  const n = text.length;
  while (i < n) {
    let value: string | null;
    if (text[i] === '"') {
      let out = "";
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        if (q === -1) throw new Error("unterminated quoted CSV field");
        out += text.slice(i, q);
        if (text[q + 1] === '"') {
          out += '"';
          i = q + 2;
        } else {
          i = q + 1;
          break;
        }
      }
      value = out;
    } else {
      let j = i;
      while (j < n && text[j] !== "," && text[j] !== "\n" && text[j] !== "\r") j++;
      value = j === i ? null : text.slice(i, j);
      i = j;
    }
    row.push({ value });
    if (text[i] === ",") {
      i++;
      continue;
    }
    if (text[i] === "\r") i++;
    if (text[i] === "\n") i++;
    rows.push(row);
    row = [];
  }
  if (row.length) rows.push(row);
  return rows;
}
