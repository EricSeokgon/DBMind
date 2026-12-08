#!/usr/bin/env node
/**
 * Manual MCP client integration check (acceptance.md §3, plan.md M7).
 *
 * Spawns the compiled server as a real child process and talks to it over
 * the actual stdio JSON-RPC transport via the official MCP TypeScript SDK's
 * `Client` + `StdioClientTransport` — the same transport a real MCP host
 * (Claude Desktop, Cursor, VS Code) uses. This is NOT a vitest test file
 * (it lives outside `tests/`); it is run once, by hand, as the quality-gate
 * record of a real client/server round trip.
 *
 * Usage: node packages/mcp-server/scripts/manual-mcp-client-check.mjs
 */
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const transport = new StdioClientTransport({
  command: process.execPath,
  args: ["packages/mcp-server/dist/server.js"],
  cwd: process.cwd(),
  env: { PATH: process.env.PATH ?? "" } // DBMIND_CONNECTIONS intentionally unset -> AC-004 path
});

const client = new Client({ name: "manual-integration-check", version: "0.1.0" });

await client.connect(transport);
console.log("[1] connected to a real stdio child-process server");

const { tools } = await client.listTools();
console.log(
  "[2] tools/list ->",
  tools.map((t) => t.name).sort()
);

const listResult = await client.callTool({ name: "list_connections", arguments: {} });
console.log("[3] tools/call list_connections ->", JSON.stringify(listResult.structuredContent));

const introspectResult = await client.callTool({
  name: "introspect_schema",
  arguments: { connectionId: "nonexistent" }
});
console.log("[4] tools/call introspect_schema(nonexistent) ->", JSON.stringify(introspectResult.structuredContent));

await client.close();
console.log("[5] closed cleanly");
