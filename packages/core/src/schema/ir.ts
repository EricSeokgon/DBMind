/**
 * Engine-neutral schema intermediate representation (IR) — REQ-002.
 *
 * Every introspected schema (Oracle or PostgreSQL) is mapped into this single
 * shape covering tables, columns, types, primary keys, foreign keys, and
 * indexes. Per plan.md §2.1, each column carries BOTH a neutral type
 * classification AND the engine's raw native type string, so no information
 * is lost in the mapping (lossless dual representation).
 */

export type NeutralColumnType =
  | "string"
  | "integer"
  | "float"
  | "boolean"
  | "date"
  | "timestamp"
  | "binary"
  | "json"
  | "unknown";

export interface ColumnIR {
  name: string;
  neutralType: NeutralColumnType;
  /** Raw, engine-specific type string (e.g. "VARCHAR2(255)", "int4"). */
  nativeType: string;
  nullable: boolean;
  defaultValue: string | null;
}

export interface PrimaryKeyIR {
  name: string | null;
  columns: string[];
}

export interface ForeignKeyIR {
  name: string;
  columns: string[];
  referencedTable: string;
  referencedColumns: string[];
}

export interface IndexIR {
  name: string;
  columns: string[];
  unique: boolean;
}

export interface TableIR {
  name: string;
  schema: string | null;
  columns: ColumnIR[];
  primaryKey: PrimaryKeyIR | null;
  foreignKeys: ForeignKeyIR[];
  indexes: IndexIR[];
}

export type EngineName = "postgresql" | "oracle";

// @MX:ANCHOR: [AUTO] 모든 introspectSchema() 구현체와 다운스트림(SPEC-API-002, SPEC-DB-003)이
// 공유하는 엔진 중립 스키마 표현 — 변경 영향도가 가장 큰 타입
// @MX:REASON: fan_in >= 3 예상 — PostgresConnector.introspectSchema, OracleConnector.introspectSchema,
// 그리고 SPEC-API-002의 MCP 응답 스키마가 이 구조에 의존한다. plan.md §2.1에서 "가장 먼저 합의하고
// 가장 늦게 바꿔야 하는 결정"으로 명시됨.
// @MX:SPEC: SPEC-DB-001 REQ-002
export interface SchemaIR {
  engine: EngineName;
  tables: TableIR[];
}

/** Build an empty {@link SchemaIR} for the given engine (useful as an accumulator seed). */
export function createEmptySchemaIR(engine: EngineName): SchemaIR {
  return { engine, tables: [] };
}
