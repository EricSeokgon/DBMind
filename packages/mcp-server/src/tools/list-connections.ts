import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { listConnectionsOutputShape } from "../schemas/connections.js";
import type { ConnectionRegistry } from "../registry/ConnectionRegistry.js";

/**
 * Pure tool logic for `list_connections` (REQ-004, REQ-005, REQ-007) —
 * separated from {@link registerListConnectionsTool} so it is directly
 * unit-testable without a live {@link McpServer}/transport.
 */
export async function buildListConnectionsResult(registry: ConnectionRegistry): Promise<CallToolResult> {
  const connections = await registry.listConnections();
  return {
    content: [
      {
        type: "text",
        text:
          connections.length === 0
            ? "구성된 연결이 없습니다."
            : `${connections.length}개의 연결이 구성되어 있습니다.`
      }
    ],
    structuredContent: { connections }
  };
}

export function registerListConnectionsTool(server: McpServer, registry: ConnectionRegistry): void {
  server.registerTool(
    "list_connections",
    {
      title: "List DB Connections",
      description:
        "구성된 모든 DB 연결의 목록을 엔진 타입과 함께 반환한다. 자격증명(비밀번호, API 키 등)은 응답에 포함되지 않는다.",
      outputSchema: listConnectionsOutputShape
    },
    () => buildListConnectionsResult(registry)
  );
}
