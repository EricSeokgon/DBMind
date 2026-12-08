import { describe, expect, it, vi } from "vitest";
import type { Connector } from "@dbmind/core";
import { createConnectorError } from "@dbmind/core";
import type { ConnectionRegistry } from "../../src/registry/ConnectionRegistry.js";
import { buildExecuteReadQueryResult } from "../../src/tools/execute-read-query.js";

function makeConnector(outcome: unknown): Connector {
  return {
    connect: vi.fn(),
    disconnect: vi.fn().mockResolvedValue(undefined),
    introspectSchema: vi.fn(),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    executeReadQuery: vi.fn().mockResolvedValue(outcome as any)
  };
}

describe("buildExecuteReadQueryResult (M4, REQ-003, REQ-006)", () => {
  it("delegates a SELECT to the matching connector and returns normalized results (AC-002)", async () => {
    const connector = makeConnector({ columns: ["id", "name"], rows: [[1, "a"]] });
    const registry: ConnectionRegistry = {
      listConnections: vi.fn(),
      resolveConnector: vi.fn().mockResolvedValue({ status: "ok", connector })
    };

    const result = await buildExecuteReadQueryResult(registry, "mydb", "SELECT id, name FROM users");

    expect(connector.executeReadQuery).toHaveBeenCalledWith("SELECT id, name FROM users");
    expect(connector.disconnect).toHaveBeenCalledTimes(1);
    expect(result.structuredContent).toEqual({
      result: { status: "ok", columns: ["id", "name"], rows: [[1, "a"]] }
    });
  });

  it("returns a structured read-only-violation error for a DDL/DML statement, not a thrown exception (AC-005, REQ-006)", async () => {
    const connErr = createConnectorError("read_only_violation", "DROP is not allowed");
    const connector = makeConnector(connErr);
    const registry: ConnectionRegistry = {
      listConnections: vi.fn(),
      resolveConnector: vi.fn().mockResolvedValue({ status: "ok", connector })
    };

    const result = await buildExecuteReadQueryResult(registry, "mydb", "DROP TABLE users");

    expect(result.structuredContent).toEqual({ result: { status: "error", error: connErr } });
    expect(result.isError).toBeUndefined();
  });

  it("returns a structured not-found error for an unregistered connectionId (AC-006)", async () => {
    const registry: ConnectionRegistry = {
      listConnections: vi.fn(),
      resolveConnector: vi.fn().mockResolvedValue({ status: "not_found" })
    };

    const result = await buildExecuteReadQueryResult(registry, "missing", "SELECT 1");

    expect(result.structuredContent).toMatchObject({
      result: { status: "error", error: { reason: "not_connected" } }
    });
  });

  it("surfaces a connection error returned while resolving the connector, without throwing", async () => {
    const connErr = createConnectorError("unreachable", "host down");
    const registry: ConnectionRegistry = {
      listConnections: vi.fn(),
      resolveConnector: vi.fn().mockResolvedValue({ status: "error", error: connErr })
    };

    const result = await buildExecuteReadQueryResult(registry, "mydb", "SELECT 1");

    expect(result.structuredContent).toEqual({ result: { status: "error", error: connErr } });
  });
});
