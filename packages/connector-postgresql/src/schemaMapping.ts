/**
 * PostgreSQL -> engine-neutral SchemaIR mapping (REQ-002, REQ-005).
 *
 * The four row shapes below match the four `information_schema` /
 * `pg_catalog` queries `PostgresConnector.introspectSchema()` issues:
 * columns, primary keys, foreign keys, indexes. Kept as plain row arrays
 * (rather than live driver objects) so the mapping logic is independently
 * unit-testable without a database connection.
 */
import type { ColumnIR, NeutralColumnType, SchemaIR, TableIR } from "@dbmind/core";

export interface PgColumnRow {
  table_schema: string;
  table_name: string;
  column_name: string;
  /** `pg` driver's `udt_name` — the raw native type (e.g. "varchar", "int4"). */
  udt_name: string;
  is_nullable: "YES" | "NO";
  column_default: string | null;
}

export interface PgPrimaryKeyRow {
  table_schema: string;
  table_name: string;
  constraint_name: string;
  column_name: string;
  ordinal_position: number;
}

export interface PgForeignKeyRow {
  table_schema: string;
  table_name: string;
  constraint_name: string;
  column_name: string;
  referenced_table: string;
  referenced_column: string;
}

export interface PgIndexRow {
  table_schema: string;
  table_name: string;
  index_name: string;
  column_name: string;
  is_unique: boolean;
}

const STRING_TYPES = new Set(["varchar", "text", "bpchar", "char", "name", "citext"]);
const INTEGER_TYPES = new Set(["int2", "int4", "int8", "smallint", "integer", "bigint", "serial", "bigserial", "smallserial"]);
const FLOAT_TYPES = new Set(["float4", "float8", "real", "double precision", "numeric", "decimal", "money"]);
const BOOLEAN_TYPES = new Set(["bool", "boolean"]);
const DATE_TYPES = new Set(["date"]);
const TIMESTAMP_TYPES = new Set(["timestamp", "timestamptz", "timestamp without time zone", "timestamp with time zone"]);
const BINARY_TYPES = new Set(["bytea"]);
const JSON_TYPES = new Set(["json", "jsonb"]);

/** Map a `pg` `udt_name` native type string to a {@link NeutralColumnType} (REQ-002). */
export function mapPgNativeType(udtName: string): NeutralColumnType {
  const t = udtName.toLowerCase();
  if (STRING_TYPES.has(t)) return "string";
  if (INTEGER_TYPES.has(t)) return "integer";
  if (FLOAT_TYPES.has(t)) return "float";
  if (BOOLEAN_TYPES.has(t)) return "boolean";
  if (DATE_TYPES.has(t)) return "date";
  if (TIMESTAMP_TYPES.has(t)) return "timestamp";
  if (BINARY_TYPES.has(t)) return "binary";
  if (JSON_TYPES.has(t)) return "json";
  return "unknown";
}

function tableKey(schema: string, table: string): string {
  return `${schema}.${table}`;
}

/**
 * Assemble a {@link SchemaIR} from the four flat PostgreSQL metadata row
 * sets. Grouping key is `(table_schema, table_name)`; a table with no PK/FK/
 * index rows gets `null` / `[]` rather than `undefined` (engine-neutral
 * shape contract — REQ-002).
 */
export function buildPostgresSchemaIR(
  columnRows: PgColumnRow[],
  primaryKeyRows: PgPrimaryKeyRow[],
  foreignKeyRows: PgForeignKeyRow[],
  indexRows: PgIndexRow[]
): SchemaIR {
  const tables = new Map<string, TableIR>();

  for (const row of columnRows) {
    const key = tableKey(row.table_schema, row.table_name);
    let table = tables.get(key);
    if (!table) {
      table = {
        name: row.table_name,
        schema: row.table_schema,
        columns: [],
        primaryKey: null,
        foreignKeys: [],
        indexes: []
      };
      tables.set(key, table);
    }
    const column: ColumnIR = {
      name: row.column_name,
      neutralType: mapPgNativeType(row.udt_name),
      nativeType: row.udt_name,
      nullable: row.is_nullable === "YES",
      defaultValue: row.column_default
    };
    table.columns.push(column);
  }

  const pkByTable = new Map<string, { name: string; columns: { position: number; name: string }[] }>();
  for (const row of primaryKeyRows) {
    const key = tableKey(row.table_schema, row.table_name);
    let pk = pkByTable.get(key);
    if (!pk) {
      pk = { name: row.constraint_name, columns: [] };
      pkByTable.set(key, pk);
    }
    pk.columns.push({ position: row.ordinal_position, name: row.column_name });
  }
  for (const [key, pk] of pkByTable) {
    const table = tables.get(key);
    if (!table) continue;
    table.primaryKey = {
      name: pk.name,
      columns: pk.columns.sort((a, b) => a.position - b.position).map((c) => c.name)
    };
  }

  const fkByConstraint = new Map<string, { table: string; name: string; columns: string[]; referencedTable: string; referencedColumns: string[] }>();
  for (const row of foreignKeyRows) {
    const key = tableKey(row.table_schema, row.table_name);
    const fkKey = `${key}#${row.constraint_name}`;
    let fk = fkByConstraint.get(fkKey);
    if (!fk) {
      fk = {
        table: key,
        name: row.constraint_name,
        columns: [],
        referencedTable: row.referenced_table,
        referencedColumns: []
      };
      fkByConstraint.set(fkKey, fk);
    }
    fk.columns.push(row.column_name);
    fk.referencedColumns.push(row.referenced_column);
  }
  for (const fk of fkByConstraint.values()) {
    const table = tables.get(fk.table);
    if (!table) continue;
    table.foreignKeys.push({
      name: fk.name,
      columns: fk.columns,
      referencedTable: fk.referencedTable,
      referencedColumns: fk.referencedColumns
    });
  }

  const idxByName = new Map<string, { table: string; name: string; columns: string[]; unique: boolean }>();
  for (const row of indexRows) {
    const key = tableKey(row.table_schema, row.table_name);
    const idxKey = `${key}#${row.index_name}`;
    let idx = idxByName.get(idxKey);
    if (!idx) {
      idx = { table: key, name: row.index_name, columns: [], unique: row.is_unique };
      idxByName.set(idxKey, idx);
    }
    idx.columns.push(row.column_name);
  }
  for (const idx of idxByName.values()) {
    const table = tables.get(idx.table);
    if (!table) continue;
    table.indexes.push({ name: idx.name, columns: idx.columns, unique: idx.unique });
  }

  return { engine: "postgresql", tables: Array.from(tables.values()) };
}
