/** Minimal, safe SQL literal rendering for generated seed files (never used with user input at runtime). */

export type SqlValue = string | number | boolean | null | readonly number[] | Record<string, unknown>;

export function sqlLiteral(value: SqlValue | undefined): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "boolean") return value ? "true" : "false";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Cannot write non-finite number ${value} to SQL`);
    return String(value);
  }
  if (typeof value === "string") return `'${value.replaceAll("'", "''")}'`;
  if (Array.isArray(value)) {
    for (const n of value) {
      if (typeof n !== "number" || !Number.isFinite(n)) throw new Error("Only finite numeric arrays are supported");
    }
    return `'{${value.join(",")}}'`;
  }
  return sqlLiteral(JSON.stringify(value));
}

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

function identifier(name: string): string {
  if (!IDENTIFIER.test(name)) throw new Error(`Invalid SQL identifier: ${name}`);
  return name;
}

/**
 * INSERT statements for rows of one table, in batches. All rows must have the same keys
 * (the column list is taken from the first row).
 */
export function insertStatements(table: string, rows: ReadonlyArray<Record<string, SqlValue>>, batchSize = 200): string[] {
  if (rows.length === 0) return [];
  const columns = Object.keys(rows[0]!).map(identifier);
  const statements: string[] = [];
  for (let i = 0; i < rows.length; i += batchSize) {
    const batch = rows.slice(i, i + batchSize);
    const values = batch.map((row, j) => {
      const keys = Object.keys(row);
      if (keys.length !== columns.length || keys.some((k, idx) => k !== columns[idx])) {
        throw new Error(`Row ${i + j + 1} of ${table} has different columns than the first row`);
      }
      return `  (${columns.map((c) => sqlLiteral(row[c])).join(", ")})`;
    });
    statements.push(`insert into public.${identifier(table)} (${columns.join(", ")}) values\n${values.join(",\n")};`);
  }
  return statements;
}
