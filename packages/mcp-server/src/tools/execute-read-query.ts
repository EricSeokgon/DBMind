import { createConnectorError, isConnectorError } from "@dbmind/core";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { executeReadQueryInputShape, executeReadQueryOutputShape } from "../schemas/connections.js";
import type { ConnectionRegistry } from "../registry/ConnectionRegistry.js";

/**
 * Pure tool logic for `execute_read_query` (REQ-003, REQ-006) — delegates to
 * the resolved connector's `executeReadQuery()`, which already applies the
 * read-only boundary guard (`@dbmind/core`'s `assertReadOnlyQuery`, REQ-009
 * of SPEC-DB-001) and returns a structured `read_only_violation` error for
 * any DDL/DML statement rather than throwing (spec.md §5 재사용 원칙 — no
 * second read-only check is implemented here).
 */
export async function buildExecuteReadQueryResult(
  registry: ConnectionRegistry,
  connectionId: string,
  sql: string
): Promise<CallToolResult> {
  const resolved = await registry.resolveConnector(connectionId);

  if (resolved.status === "not_found") {
    const error = createConnectorError("not_connected", `connection '${connectionId}' is not registered`);
    return {
      content: [{ type: "text", text: error.message }],
      structuredContent: { result: { status: "error", error } }
    };
  }

  if (resolved.status === "error") {
    return {
      content: [{ type: "text", text: resolved.error.message }],
      structuredContent: { result: { status: "error", error: resolved.error } }
    };
  }

  const { connector } = resolved;
  try {
    const outcome = await connector.executeReadQuery(sql);
    if (isConnectorError(outcome)) {
      return {
        content: [{ type: "text", text: outcome.message }],
        structuredContent: { result: { status: "error", error: outcome } }
      };
    }
    return {
      content: [{ type: "text", text: `${outcome.rows.length}개 행을 반환했습니다.` }],
      structuredContent: { result: { status: "ok", columns: outcome.columns, rows: outcome.rows } }
    };
  } finally {
    await connector.disconnect();
  }
}

export function registerExecuteReadQueryTool(server: McpServer, registry: ConnectionRegistry): void {
  server.registerTool(
    "execute_read_query",
    {
      title: "Execute Read-Only Query",
      description:
        "주어진 connectionId에 네이티브 읽기 전용 SQL(SELECT/WITH)을 실행하고 정규화된 결과를 반환한다. DDL/DML 문은 구조화된 에러로 거부된다 (REQ-006).",
      inputSchema: executeReadQueryInputShape,
      outputSchema: executeReadQueryOutputShape
    },
    ({ connectionId, sql }) => buildExecuteReadQueryResult(registry, connectionId, sql)
  );
}
