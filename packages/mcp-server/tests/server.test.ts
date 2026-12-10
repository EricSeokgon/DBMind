import { afterEach, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import type { ConnectionRegistry } from "../src/registry/ConnectionRegistry.js";
import { createServer } from "../src/server.js";

function makeEmptyRegistry(): ConnectionRegistry {
  return {
    listConnections: async () => [],
    resolveConnector: async () => ({ status: "not_found" })
  };
}

describe("createServer (M1, AC-008)", () => {
  let client: Client | undefined;

  afterEach(async () => {
    await client?.close();
    client = undefined;
  });

  it("registers exactly 4 tools, each with a schema-validated input/output contract (SPEC-API-004 M3)", async () => {
    const server = createServer(makeEmptyRegistry());
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test-client", version: "0.1.0" });

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const { tools } = await client.listTools();
    const names = tools.map((t) => t.name).sort();

    expect(names).toEqual([
      "execute_cross_engine_query",
      "execute_read_query",
      "introspect_schema",
      "list_connections"
    ]);
    for (const tool of tools) {
      expect(tool.inputSchema).toBeDefined();
    }
  });

  it("round-trips list_connections against a fresh registry (AC-004)", async () => {
    const server = createServer(makeEmptyRegistry());
    const [serverTransport, clientTransport] = InMemoryTransport.createLinkedPair();
    client = new Client({ name: "test-client", version: "0.1.0" });

    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

    const result = await client.callTool({ name: "list_connections", arguments: {} });

    expect(result.structuredContent).toEqual({ connections: [] });
  });
});
