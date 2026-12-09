/**
 * Cross-engine query types (SPEC-DB-003 REQ-001, REQ-002, REQ-007, REQ-010,
 * REQ-012).
 *
 * These types extend packages/core's existing Connector/SchemaIR/
 * ConnectorError surface (SPEC-DB-001) without redefining it — see plan.md
 * §2.2. The core layer knows nothing about connectionId/registry concepts
 * (those belong to packages/mcp-server, SPEC-API-002); a {@link
 * CrossEngineSubquery} carries an already-connected {@link Connector}
 * instance directly.
 */
// @MX:ANCHOR: [AUTO] 이후 모든 cross-engine 병합/호환성/정규화 로직과 향후 MCP 노출
// SPEC이 의존하는 공유 타입 모양
// @MX:REASON: fan_in >= 3 예상 — compatibility.ts, normalize.ts,
// executeCrossEngineQuery.ts가 모두 이 타입에 의존하며, 향후 MCP 노출 SPEC도
// 이 모양에 의존한다. plan.md §2.2에서 "변경 영향도: 높음"으로 명시된 결정.
// @MX:SPEC: SPEC-DB-003 REQ-001
import type { ConnectorError } from "../errors/ConnectorError.js";
import type { Connector } from "../connector/Connector.js";

/** Identifies a join key value's origin table/column, for IR neutralType lookup (plan.md §2.2). */
export interface JoinKeySource {
  table: string;
  column: string;
}

/**
 * A join key specification: where to read the join value from the
 * subquery's result (`joinKeyColumn`), and where the value's IR type comes
 * from (`joinKeySource`) — the result column name alone carries no type
 * information (`QueryResult.rows` is `unknown[][]`).
 */
export interface JoinKeySpec {
  /** Column name to read the join value from in the subquery's QueryResult.columns. */
  joinKeyColumn: string;
  /** Origin table/column used to resolve the join key's neutralType via introspectSchema(). */
  joinKeySource: JoinKeySource;
}

/** One already-decomposed, engine-targeted native SQL subquery (REQ-001, REQ-013). */
export interface CrossEngineSubquery {
  connector: Connector;
  sql: string;
  joinKey: JoinKeySpec;
}

/** Explicit intent to bypass family-incompatibility rejection for a join key (REQ-012). */
export type CoercionDirective = "toString" | "toNumber";

/** Join specification (REQ-004, REQ-005, REQ-011, REQ-012). */
export interface JoinSpec {
  type: "inner" | "left";
  /** When supplied, bypasses the family-compatibility rejection (REQ-010) for the join key (REQ-012). */
  coerce?: CoercionDirective;
  /** Request per-engine contributed row counts (REQ-011 — optional, non-blocking). */
  diagnostics?: boolean;
}

/** Per-engine row counts independently contributed prior to merge (REQ-011). */
export interface CrossEngineDiagnostics {
  leftRowCount: number;
  rightRowCount: number;
}

/** Merged cross-engine result — namespaced union of both subqueries' columns (REQ-002). */
export interface CrossEngineQueryResult {
  columns: string[];
  rows: unknown[][];
  diagnostics?: CrossEngineDiagnostics;
}

export type CrossEngineErrorReason =
  | "subquery_failed"
  | "incompatible_join_key_types"
  | "join_key_not_found";

/** Structured cross-engine error (REQ-001, REQ-007, REQ-010). */
export interface CrossEngineError {
  status: "error";
  reason: CrossEngineErrorReason;
  message: string;
  /** Present when reason === "subquery_failed" (REQ-007) — which side failed. */
  failedSide?: "left" | "right";
  /** Present when reason === "subquery_failed" — the underlying connector error, unmodified (REQ-015). */
  connectorError?: ConnectorError;
}

export type CrossEngineOutcome = CrossEngineQueryResult | CrossEngineError;

/** Build a structured {@link CrossEngineError}. */
export function createCrossEngineError(
  reason: CrossEngineErrorReason,
  message: string,
  extra?: Pick<CrossEngineError, "failedSide" | "connectorError">
): CrossEngineError {
  return { status: "error", reason, message, ...extra };
}

/** Type guard distinguishing a {@link CrossEngineError} from a success value. */
export function isCrossEngineError(value: unknown): value is CrossEngineError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.status === "error" &&
    typeof candidate.reason === "string" &&
    typeof candidate.message === "string"
  );
}
