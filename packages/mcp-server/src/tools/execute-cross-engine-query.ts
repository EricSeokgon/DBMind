import { createConnectorError, executeCrossEngineQuery, isCrossEngineError } from "@dbmind/core";
import type { Connector, CrossEngineSubquery, JoinKeySpec, JoinSpec } from "@dbmind/core";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  executeCrossEngineQueryInputShape,
  executeCrossEngineQueryOutputShape
} from "../schemas/connections.js";
import type { ConnectionRegistry, ResolveConnectorResult } from "../registry/ConnectionRegistry.js";

/** One connectionId-paired subquery as received over the MCP wire (spec.md §3.1). */
export interface CrossEngineQuerySubqueryInput {
  connectionId: string;
  sql: string;
  joinKey: JoinKeySpec;
}

/**
 * Pure tool logic for `execute_cross_engine_query` (REQ-001 through
 * REQ-007) — a thin delegating wrapper (spec.md §2 glossary). The only
 * judgment this function makes is "did both connectionIds resolve?"
 * (plan.md §2.3); join-key compatibility, value normalization, the merge
 * algorithm, and partial-failure classification all remain
 * `executeCrossEngineQuery`'s responsibility (SPEC-DB-003, REQ-008 — not
 * reimplemented here).
 */
// @MX:ANCHOR: [AUTO] execute_cross_engine_query MCP 도구의 유일한 진입점 —
// registerExecuteCrossEngineQueryTool과 전체 단위 테스트가 이 함수를 통해
// 동작을 검증한다.
// @MX:REASON: fan_in >= 3 예상 — registerExecuteCrossEngineQueryTool, 그리고
// AC-001~AC-012를 검증하는 다수의 테스트 케이스가 이 함수에 의존한다.
// 시그니처 변경은 도구 등록과 테스트 전체에 영향을 준다.
// @MX:SPEC: SPEC-API-004 REQ-001
export async function buildExecuteCrossEngineQueryResult(
  registry: ConnectionRegistry,
  subqueries: readonly [CrossEngineQuerySubqueryInput, CrossEngineQuerySubqueryInput],
  join: JoinSpec
): Promise<CallToolResult> {
  const [leftInput, rightInput] = subqueries;

  // REQ-002/REQ-006: resolve both connectionIds in parallel — the same
  // resolveConnector(connectionId) pattern the existing 3 tools already use
  // (spec.md §3.1), called twice rather than widening ConnectionRegistry's
  // interface (plan.md §2.1).
  const [leftResolved, rightResolved] = await Promise.all([
    registry.resolveConnector(leftInput.connectionId),
    registry.resolveConnector(rightInput.connectionId)
  ]);

  const leftConnectionError = connectionErrorFor(leftResolved, leftInput.connectionId);
  const rightConnectionError = connectionErrorFor(rightResolved, rightInput.connectionId);

  if (leftConnectionError || rightConnectionError) {
    // REQ-007: disconnect whichever side(s) actually resolved, even though
    // the overall call is failing on the other side (AC-008).
    await Promise.all([
      leftResolved.status === "ok" ? leftResolved.connector.disconnect() : undefined,
      rightResolved.status === "ok" ? rightResolved.connector.disconnect() : undefined
    ]);

    const side: "left" | "right" = leftConnectionError ? "left" : "right";
    const error = (leftConnectionError ?? rightConnectionError)!;
    return {
      content: [{ type: "text", text: error.message }],
      structuredContent: { result: { status: "error", error: { source: "connection_resolution", side, error } } }
    };
  }

  // Both sides resolved — TypeScript can't narrow this from the checks
  // above, so the `status === "ok"` branches are asserted directly.
  const leftConnector = (leftResolved as { status: "ok"; connector: Connector }).connector;
  const rightConnector = (rightResolved as { status: "ok"; connector: Connector }).connector;

  try {
    const leftSubquery: CrossEngineSubquery = { connector: leftConnector, sql: leftInput.sql, joinKey: leftInput.joinKey };
    const rightSubquery: CrossEngineSubquery = {
      connector: rightConnector,
      sql: rightInput.sql,
      joinKey: rightInput.joinKey
    };

    // REQ-003/REQ-004/REQ-005/REQ-008: delegated to SPEC-DB-003's
    // executeCrossEngineQuery unmodified — no join-key compatibility check,
    // value normalization, or merge logic is reimplemented here.
    const outcome = await executeCrossEngineQuery([leftSubquery, rightSubquery], join);

    if (isCrossEngineError(outcome)) {
      return {
        content: [{ type: "text", text: outcome.message }],
        structuredContent: { result: { status: "error", error: { source: "core", error: outcome } } }
      };
    }

    return {
      content: [{ type: "text", text: `${outcome.rows.length}개 병합 행을 반환했습니다.` }],
      structuredContent: {
        result: {
          status: "ok",
          columns: outcome.columns,
          rows: outcome.rows,
          ...(outcome.diagnostics ? { diagnostics: outcome.diagnostics } : {})
        }
      }
    };
  } finally {
    // REQ-007: unconditional disconnect of both resolved connectors,
    // regardless of a core success/error/exception outcome (AC-006, AC-007).
    await Promise.all([leftConnector.disconnect(), rightConnector.disconnect()]);
  }
}

/** Returns a ConnectorError when `resolved` did not succeed, else `undefined` (spec.md §3.1). */
function connectionErrorFor(resolved: ResolveConnectorResult, connectionId: string) {
  if (resolved.status === "not_found") {
    return createConnectorError("not_connected", `connection '${connectionId}' is not registered`);
  }
  if (resolved.status === "error") {
    return resolved.error;
  }
  return undefined;
}

export function registerExecuteCrossEngineQueryTool(server: McpServer, registry: ConnectionRegistry): void {
  server.registerTool(
    "execute_cross_engine_query",
    {
      title: "Execute Cross-Engine Query",
      description:
        "정확히 2개의 connectionId 기반 하위 질의와 1개의 join 사양을 받아, 각 connectionId를 Connector로 해석한 뒤 @dbmind/core의 executeCrossEngineQuery에 위임하고 그 병합 결과(또는 에러)를 그대로 반환한다 (REQ-001~REQ-008).",
      inputSchema: executeCrossEngineQueryInputShape,
      outputSchema: executeCrossEngineQueryOutputShape
    },
    ({ subqueries, join }) => buildExecuteCrossEngineQueryResult(registry, subqueries, join)
  );
}
