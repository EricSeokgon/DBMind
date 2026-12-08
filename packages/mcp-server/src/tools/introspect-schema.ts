import { createConnectorError, isConnectorError } from "@dbmind/core";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { introspectSchemaInputShape, introspectSchemaOutputShape } from "../schemas/connections.js";
import type { ConnectionRegistry } from "../registry/ConnectionRegistry.js";

/**
 * Pure tool logic for `introspect_schema` (REQ-002) — delegates to the
 * resolved connector's `introspectSchema()` without reimplementing any
 * introspection logic (spec.md §5 재사용 원칙), and always disconnects once
 * the call completes, success or failure.
 */
export async function buildIntrospectSchemaResult(
  registry: ConnectionRegistry,
  connectionId: string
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
    const outcome = await connector.introspectSchema();
    if (isConnectorError(outcome)) {
      return {
        content: [{ type: "text", text: outcome.message }],
        structuredContent: { result: { status: "error", error: outcome } }
      };
    }
    return {
      content: [{ type: "text", text: `${outcome.tables.length}개 테이블의 스키마를 조회했습니다.` }],
      structuredContent: { result: { status: "ok", schema: outcome } }
    };
  } finally {
    await connector.disconnect();
  }
}

export function registerIntrospectSchemaTool(server: McpServer, registry: ConnectionRegistry): void {
  server.registerTool(
    "introspect_schema",
    {
      title: "Introspect DB Schema",
      description:
        "주어진 connectionId의 스키마(테이블/컬럼/키/인덱스)를 엔진-중립 IR로 조회한다. SPEC-DB-001의 introspectSchema()에 그대로 위임한다.",
      inputSchema: introspectSchemaInputShape,
      outputSchema: introspectSchemaOutputShape
    },
    ({ connectionId }) => buildIntrospectSchemaResult(registry, connectionId)
  );
}
