/**
 * Zod schemas for the three MCP tools this package exposes (spec.md REQ-001,
 * plan.md §2.1). These schemas validate the MCP wire contract only — the
 * shapes they describe (SchemaIR, ConnectorError, QueryResult) are defined
 * once in `@dbmind/core` and are mirrored here field-for-field so the MCP
 * input/output contract stays schema-validated without reimplementing any
 * `@dbmind/core` logic (spec.md §5 재사용 원칙).
 */
import { z } from "zod";

// @MX:NOTE: [AUTO] 이 파일의 스키마는 @dbmind/core의 타입(Connector.ts, ir.ts,
// ConnectorError.ts)을 MCP 와이어 포맷으로 검증하기 위한 거울(mirror)이다 —
// core의 로직을 재구현하지 않고, 그 출력 모양만 선언적으로 명시한다.

export const engineNameSchema = z.enum(["postgresql", "oracle"]);

export const connectionSummarySchema = z.object({
  connectionId: z.string(),
  engine: engineNameSchema
});

export const connectorErrorSchema = z.object({
  status: z.literal("error"),
  reason: z.enum(["auth_failed", "unreachable", "timeout", "read_only_violation", "not_connected", "unknown"]),
  message: z.string()
});

const neutralColumnTypeSchema = z.enum([
  "string",
  "integer",
  "float",
  "boolean",
  "date",
  "timestamp",
  "binary",
  "json",
  "unknown"
]);

const columnIrSchema = z.object({
  name: z.string(),
  neutralType: neutralColumnTypeSchema,
  nativeType: z.string(),
  nullable: z.boolean(),
  defaultValue: z.string().nullable()
});

const primaryKeyIrSchema = z.object({
  name: z.string().nullable(),
  columns: z.array(z.string())
});

const foreignKeyIrSchema = z.object({
  name: z.string(),
  columns: z.array(z.string()),
  referencedTable: z.string(),
  referencedColumns: z.array(z.string())
});

const indexIrSchema = z.object({
  name: z.string(),
  columns: z.array(z.string()),
  unique: z.boolean()
});

const tableIrSchema = z.object({
  name: z.string(),
  schema: z.string().nullable(),
  columns: z.array(columnIrSchema),
  primaryKey: primaryKeyIrSchema.nullable(),
  foreignKeys: z.array(foreignKeyIrSchema),
  indexes: z.array(indexIrSchema)
});

export const schemaIrSchema = z.object({
  engine: engineNameSchema,
  tables: z.array(tableIrSchema)
});

export const queryResultSchema = z.object({
  columns: z.array(z.string()),
  rows: z.array(z.array(z.unknown()))
});

// --- list_connections ---------------------------------------------------

export const listConnectionsOutputShape = {
  connections: z.array(connectionSummarySchema)
};

// --- introspect_schema ----------------------------------------------------

export const introspectSchemaInputShape = {
  connectionId: z.string().min(1)
};

export const introspectSchemaResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), schema: schemaIrSchema }),
  z.object({ status: z.literal("error"), error: connectorErrorSchema })
]);

export const introspectSchemaOutputShape = {
  result: introspectSchemaResultSchema
};

// --- execute_read_query -----------------------------------------------

export const executeReadQueryInputShape = {
  connectionId: z.string().min(1),
  sql: z.string().min(1)
};

export const executeReadQueryResultSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("ok"), columns: z.array(z.string()), rows: z.array(z.array(z.unknown())) }),
  z.object({ status: z.literal("error"), error: connectorErrorSchema })
]);

export const executeReadQueryOutputShape = {
  result: executeReadQueryResultSchema
};

// --- execute_cross_engine_query (SPEC-API-004) --------------------------
//
// Mirrors @dbmind/core's JoinKeySpec/JoinSpec/CrossEngineQueryResult/
// CrossEngineError field-for-field (SPEC-DB-003) so this MCP layer adds no
// renaming/translation logic (spec.md §2.2, §5 재사용 원칙). The only
// genuinely new shape here is the `subqueries` 2-tuple (REQ-009) and the
// `source`-tagged error union distinguishing connection-resolution failures
// (this SPEC) from core's CrossEngineError (SPEC-DB-003) — spec.md §3.1,
// plan.md §2.3.

const joinKeySourceSchema = z.object({
  table: z.string(),
  column: z.string()
});

const joinKeySpecSchema = z.object({
  joinKeyColumn: z.string(),
  joinKeySource: joinKeySourceSchema
});

/** One connectionId-paired subquery (REQ-001, REQ-012). `connectionId` MUST
 * be a plain string — a non-string value (e.g. a Connector-shaped object)
 * is rejected here, before any handler logic runs (AC-009b). */
const crossEngineSubqueryInputSchema = z.object({
  connectionId: z.string().min(1),
  sql: z.string().min(1),
  joinKey: joinKeySpecSchema
});

const joinSpecSchema = z.object({
  type: z.enum(["inner", "left"]),
  coerce: z.enum(["toString", "toNumber"]).optional(),
  diagnostics: z.boolean().optional()
});

export const executeCrossEngineQueryInputShape = {
  // REQ-009: exactly two subqueries, enforced as a 2-tuple at the schema
  // level — no separate runtime length check in the handler.
  subqueries: z.tuple([crossEngineSubqueryInputSchema, crossEngineSubqueryInputSchema]),
  join: joinSpecSchema
};

const crossEngineDiagnosticsSchema = z.object({
  leftRowCount: z.number(),
  rightRowCount: z.number()
});

/** A connectionId failed to resolve before `executeCrossEngineQuery` was ever invoked (spec.md §3.1). */
const connectionResolutionErrorSchema = z.object({
  source: z.literal("connection_resolution"),
  side: z.enum(["left", "right"]),
  error: connectorErrorSchema
});

/** Both connectionIds resolved; `executeCrossEngineQuery` (SPEC-DB-003) itself returned a CrossEngineError. */
const crossEngineCoreErrorSchema = z.object({
  source: z.literal("core"),
  error: z.object({
    status: z.literal("error"),
    reason: z.enum(["subquery_failed", "incompatible_join_key_types", "join_key_not_found"]),
    message: z.string(),
    failedSide: z.enum(["left", "right"]).optional(),
    connectorError: connectorErrorSchema.optional()
  })
});

export const executeCrossEngineQueryResultSchema = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("ok"),
    columns: z.array(z.string()),
    rows: z.array(z.array(z.unknown())),
    diagnostics: crossEngineDiagnosticsSchema.optional()
  }),
  z.object({
    status: z.literal("error"),
    error: z.discriminatedUnion("source", [connectionResolutionErrorSchema, crossEngineCoreErrorSchema])
  })
]);

export const executeCrossEngineQueryOutputShape = {
  result: executeCrossEngineQueryResultSchema
};
