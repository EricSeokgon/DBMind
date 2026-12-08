import { describe, expect, it, vi } from "vitest";
import type { ConnectionRegistry } from "../../src/registry/ConnectionRegistry.js";
import { buildListConnectionsResult } from "../../src/tools/list-connections.js";

function makeRegistry(
  connections: Array<{ connectionId: string; engine: "postgresql" | "oracle" }>
): ConnectionRegistry {
  return {
    listConnections: vi.fn().mockResolvedValue(connections),
    resolveConnector: vi.fn()
  };
}

describe("buildListConnectionsResult (M2, REQ-004, REQ-007)", () => {
  it("returns the configured connections with engine type, no credential fields (AC-003)", async () => {
    const registry = makeRegistry([{ connectionId: "mydb", engine: "postgresql" }]);

    const result = await buildListConnectionsResult(registry);

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({
      connections: [{ connectionId: "mydb", engine: "postgresql" }]
    });
    expect(JSON.stringify(result)).not.toMatch(/password/i);
  });

  it("returns an empty well-formed array when no connections are configured (AC-004, REQ-005)", async () => {
    const registry = makeRegistry([]);

    const result = await buildListConnectionsResult(registry);

    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ connections: [] });
  });
});
