/**
 * DBMind MCP server entrypoint — bootstraps an `McpServer` instance and
 * registers the four tool-surface capabilities exposed to date:
 * `list_connections`, `introspect_schema`, `execute_read_query`
 * (SPEC-API-002, M1, REQ-001) and `execute_cross_engine_query`
 * (SPEC-API-004). Each is a thin schema-validated wrapper that delegates to
 * `@dbmind/core` without reimplementing its logic (spec.md §5).
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import type { ConnectionRegistry } from "./registry/ConnectionRegistry.js";
import { EnvConnectionRegistry } from "./registry/EnvConnectionRegistry.js";
import { registerListConnectionsTool } from "./tools/list-connections.js";
import { registerIntrospectSchemaTool } from "./tools/introspect-schema.js";
import { registerExecuteReadQueryTool } from "./tools/execute-read-query.js";
import { registerExecuteCrossEngineQueryTool } from "./tools/execute-cross-engine-query.js";

export const SERVER_NAME = "dbmind-mcp-server";
export const SERVER_VERSION = "0.1.0";

/**
 * Builds a fully-configured {@link McpServer}, not yet connected to any
 * transport. `registry` defaults to the environment-variable-backed
 * {@link EnvConnectionRegistry} (plan.md §2.2 MVP default) but is
 * injectable so callers (tests, alternative hosts) can supply their own.
 */
// @MX:ANCHOR: [AUTO] MCP 클라이언트(Claude Desktop 등)가 연결하는 진입점 —
// 이 함수가 등록하는 4개 도구(list_connections, introspect_schema,
// execute_read_query, execute_cross_engine_query)가 전체 외부 표면이다.
// @MX:REASON: fan_in >= 3 — main()과 모든 서버 통합 테스트가 이 함수를 통해
// 서버를 구성한다. 도구 등록 순서나 스키마를 바꾸면 클라이언트와의 하위
// 호환성에 영향을 준다.
// @MX:SPEC: SPEC-API-002 REQ-001, SPEC-API-004 REQ-001
export function createServer(registry: ConnectionRegistry = new EnvConnectionRegistry()): McpServer {
  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });

  registerListConnectionsTool(server, registry);
  registerIntrospectSchemaTool(server, registry);
  registerExecuteReadQueryTool(server, registry);
  registerExecuteCrossEngineQueryTool(server, registry);

  return server;
}

/** Connects a freshly-built server to stdio. Exported for test coverage. */
export async function main(): Promise<void> {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const isMainModule = process.argv[1] !== undefined && import.meta.url === `file://${process.argv[1]}`;

if (isMainModule) {
  main().catch((err: unknown) => {
    console.error("dbmind-mcp-server failed to start:", err);
    process.exitCode = 1;
  });
}
