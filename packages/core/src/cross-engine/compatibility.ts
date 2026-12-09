/**
 * Join-key neutral-type family compatibility check (SPEC-DB-003 REQ-006,
 * REQ-009, REQ-010, REQ-012).
 *
 * Family table and resolution logic directly addressing the IR
 * type-simplification risk recorded in SPEC-DB-001/plan.md §5 — see
 * plan.md §2.3.
 */
import { isConnectorError } from "../errors/ConnectorError.js";
import type { Connector } from "../connector/Connector.js";
import type { NeutralColumnType } from "../schema/ir.js";
import { createCrossEngineError, isCrossEngineError } from "./types.js";
import type { CoercionDirective, CrossEngineError, JoinKeySource } from "./types.js";

/** Compatibility family grouping (spec.md §5 family table). */
export type NeutralTypeFamily = "numeric" | "textual" | "temporal" | "boolean" | "opaque";

const FAMILY_BY_TYPE: Record<NeutralColumnType, NeutralTypeFamily> = {
  integer: "numeric",
  float: "numeric",
  string: "textual",
  date: "temporal",
  timestamp: "temporal",
  boolean: "boolean",
  binary: "opaque",
  json: "opaque",
  unknown: "opaque"
};

/** Maps a {@link NeutralColumnType} to its compatibility family (spec.md §5). */
export function familyOf(type: NeutralColumnType): NeutralTypeFamily {
  return FAMILY_BY_TYPE[type];
}

export interface JoinKeyTypeResolution {
  neutralType: NeutralColumnType;
}

type ResolveJoinKeyTypeOutcome = JoinKeyTypeResolution | CrossEngineError;

/**
 * Resolves a join key's declared source column to its IR `neutralType` via
 * the matching connector's `introspectSchema()` (REQ-009). Never throws —
 * every failure path (introspection failure, missing table, missing column)
 * returns a structured `join_key_not_found` {@link CrossEngineError}
 * (plan.md §5 risk mitigation), matching the existing REQ-007 no-unhandled-
 * exception principle.
 */
export async function resolveJoinKeyType(
  connector: Connector,
  source: JoinKeySource,
  side: "left" | "right"
): Promise<ResolveJoinKeyTypeOutcome> {
  const schemaOutcome = await connector.introspectSchema();
  if (isConnectorError(schemaOutcome)) {
    return createCrossEngineError(
      "join_key_not_found",
      `${side} join key schema introspection failed: ${schemaOutcome.message}`,
      { failedSide: side, connectorError: schemaOutcome }
    );
  }

  const table = schemaOutcome.tables.find((candidate) => candidate.name === source.table);
  if (!table) {
    return createCrossEngineError(
      "join_key_not_found",
      `${side} join key source table "${source.table}" not found in introspected schema`
    );
  }

  const column = table.columns.find((candidate) => candidate.name === source.column);
  if (!column) {
    return createCrossEngineError(
      "join_key_not_found",
      `${side} join key source column "${source.table}.${source.column}" not found in introspected schema`
    );
  }

  return { neutralType: column.neutralType };
}

export interface JoinKeyCompatibility {
  compatible: true;
  leftType: NeutralColumnType;
  rightType: NeutralColumnType;
}

export type JoinKeyCompatibilityOutcome = JoinKeyCompatibility | CrossEngineError;

// @MX:NOTE: [AUTO] product.md §3.1 핵심 차별 기능(이종 멀티 엔진 통합 질의)의
// 안전장치 — 이 게이트를 통과하지 못하면 어떤 하위 질의도 실행되지 않는다
// (REQ-010: 명시적 coercion 없이는 family 불일치/opaque 타입을 실행 전에 거부).
// @MX:SPEC: SPEC-DB-003 REQ-009, REQ-010, REQ-012
/**
 * Checks join-key type-family compatibility across two connectors
 * (REQ-009, REQ-010). When `coerce` is supplied, bypasses the
 * family-incompatibility rejection for that join key (REQ-012).
 */
export async function checkJoinKeyCompatibility(
  leftConnector: Connector,
  leftSource: JoinKeySource,
  rightConnector: Connector,
  rightSource: JoinKeySource,
  coerce?: CoercionDirective
): Promise<JoinKeyCompatibilityOutcome> {
  const leftResolved = await resolveJoinKeyType(leftConnector, leftSource, "left");
  if (isCrossEngineError(leftResolved)) {
    return leftResolved;
  }

  const rightResolved = await resolveJoinKeyType(rightConnector, rightSource, "right");
  if (isCrossEngineError(rightResolved)) {
    return rightResolved;
  }

  if (coerce) {
    return { compatible: true, leftType: leftResolved.neutralType, rightType: rightResolved.neutralType };
  }

  const leftFamily = familyOf(leftResolved.neutralType);
  const rightFamily = familyOf(rightResolved.neutralType);
  // different families, OR either side opaque (including when both sides
  // resolve to the SAME opaque type) — REQ-010.
  const incompatible = leftFamily !== rightFamily || leftFamily === "opaque";

  if (incompatible) {
    return createCrossEngineError(
      "incompatible_join_key_types",
      `join key type families incompatible: left=${leftResolved.neutralType} (${leftFamily}), right=${rightResolved.neutralType} (${rightFamily})`
    );
  }

  return { compatible: true, leftType: leftResolved.neutralType, rightType: rightResolved.neutralType };
}
