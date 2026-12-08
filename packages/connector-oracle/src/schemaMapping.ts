/**
 * Oracle -> engine-neutral SchemaIR mapping (REQ-002, REQ-005).
 *
 * Row shapes match the four `ALL_*` data-dictionary queries
 * `OracleConnector.introspectSchema()` issues: columns, primary keys,
 * foreign keys, indexes. Kept as plain row arrays (rather than live driver
 * result sets) so the mapping logic is independently unit-testable without
 * a database connection.
 */
import type { ColumnIR, NeutralColumnType, SchemaIR, TableIR } from "@dbmind/core";

export interface OracleColumnRow {
  owner: string;
  table_name: string;
  column_name: string;
  /** `ALL_TAB_COLUMNS.DATA_TYPE` — the raw native type (e.g. "VARCHAR2", "NUMBER"). */
  data_type: string;
  /** `ALL_TAB_COLUMNS.DATA_SCALE` — disambiguates NUMBER as integer (scale 0) vs float. */
  data_scale: number | null;
  nullable: "Y" | "N";
  data_default: string | null;
}

export interface OraclePrimaryKeyRow {
  owner: string;
  table_name: string;
  constraint_name: string;
  column_name: string;
  position: number;
}

export interface OracleForeignKeyRow {
  owner: string;
  table_name: string;
  constraint_name: string;
  column_name: string;
  referenced_table: string;
  referenced_column: string;
}

export interface OracleIndexRow {
  owner: string;
  table_name: string;
  index_name: string;
  column_name: string;
  is_unique: boolean;
}

const STRING_TYPES = new Set(["VARCHAR2", "NVARCHAR2", "CHAR", "NCHAR", "CLOB", "NCLOB", "LONG"]);
const FLOAT_TYPES = new Set(["FLOAT", "BINARY_FLOAT", "BINARY_DOUBLE"]);
const BINARY_TYPES = new Set(["RAW", "LONG RAW", "BLOB", "BFILE"]);

/**
 * Map an Oracle `DATA_TYPE` (+ optional `DATA_SCALE` for `NUMBER` disambiguation)
 * to a {@link NeutralColumnType} (REQ-002). Oracle's `DATE` includes a
 * time-of-day component (unlike ANSI DATE), so it is classified as
 * `timestamp` rather than `date` — a documented, deliberate mapping decision.
 */
export function mapOracleNativeType(dataType: string, dataScale?: number | null): NeutralColumnType {
  const t = dataType.toUpperCase();

  if (STRING_TYPES.has(t)) return "string";
  if (FLOAT_TYPES.has(t)) return "float";
  if (BINARY_TYPES.has(t)) return "binary";
  if (t === "DATE" || t.startsWith("TIMESTAMP")) return "timestamp";

  if (t === "NUMBER") {
    // scale 0 (or absent, treated conservatively as integer-only when explicitly 0)
    // is Oracle's convention for an integer-valued NUMBER column.
    return dataScale === 0 ? "integer" : "float";
  }

  return "unknown";
}

function tableKey(owner: string, table: string): string {
  return `${owner}.${table}`;
}

/**
 * Assemble a {@link SchemaIR} from the four flat Oracle metadata row sets.
 * Grouping key is `(owner, table_name)`; a table with no PK/FK/index rows
 * gets `null` / `[]` rather than `undefined` (engine-neutral shape contract
 * — REQ-002), matching `buildPostgresSchemaIR`'s contract.
 */
export function buildOracleSchemaIR(
  columnRows: OracleColumnRow[],
  primaryKeyRows: OraclePrimaryKeyRow[],
  foreignKeyRows: OracleForeignKeyRow[],
  indexRows: OracleIndexRow[]
): SchemaIR {
  const tables = new Map<string, TableIR>();

  for (const row of columnRows) {
    const key = tableKey(row.owner, row.table_name);
    let table = tables.get(key);
    if (!table) {
      table = {
        name: row.table_name,
        schema: row.owner,
        columns: [],
        primaryKey: null,
        foreignKeys: [],
        indexes: []
      };
      tables.set(key, table);
    }
    const column: ColumnIR = {
      name: row.column_name,
      neutralType: mapOracleNativeType(row.data_type, row.data_scale),
      nativeType: row.data_type,
      nullable: row.nullable === "Y",
      defaultValue: row.data_default
    };
    table.columns.push(column);
  }

  const pkByTable = new Map<string, { name: string; columns: { position: number; name: string }[] }>();
  for (const row of primaryKeyRows) {
    const key = tableKey(row.owner, row.table_name);
    let pk = pkByTable.get(key);
    if (!pk) {
      pk = { name: row.constraint_name, columns: [] };
      pkByTable.set(key, pk);
    }
    pk.columns.push({ position: row.position, name: row.column_name });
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
    const key = tableKey(row.owner, row.table_name);
    const fkKey = `${key}#${row.constraint_name}`;
    let fk = fkByConstraint.get(fkKey);
    if (!fk) {
      fk = { table: key, name: row.constraint_name, columns: [], referencedTable: row.referenced_table, referencedColumns: [] };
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
    const key = tableKey(row.owner, row.table_name);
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

  return { engine: "oracle", tables: Array.from(tables.values()) };
}
