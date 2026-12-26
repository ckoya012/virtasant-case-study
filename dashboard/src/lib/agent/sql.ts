import { duckdb, formatDialect } from "sql-formatter";

/**
 * The agent's SQL as people read it: one clause per line, indented, keywords upper case and
 * functions lower case (sql-formatter, DuckDB dialect; the TypeScript counterpart of sqlglot's
 * pretty print). Formatting is display only: the query that ran is unchanged. Anything the
 * formatter can't parse is shown as written.
 */
export function prettySql(sql: string): string {
  try {
    return formatDialect(sql, {
      dialect: duckdb, // by name (`language`) would bundle every dialect there is
      keywordCase: "upper",
      dataTypeCase: "upper",
      functionCase: "lower",
      tabWidth: 2,
    });
  } catch {
    return sql;
  }
}
