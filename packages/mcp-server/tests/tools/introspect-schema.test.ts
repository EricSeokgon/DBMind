import { describe, expect, it, vi } from "vitest";
import type { Connector } from "@dbmind/core";
import { createConnectorError, createEmptySchemaIR } from "@dbmind/core";
import type { ConnectionRegistry } from "../../src/registry/ConnectionRegistry.js";
import { buildIntrospectSchemaResult } from "../../src/tools/introspect-schema.js";

function makeConnector(outcome: unknown): Connector {
  return {
    connect: vi.fn(),
    disconnect: vi.fn().mockResolvedValue(undefined),
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    introspectSchema: vi.fn().mockResolvedValue(outcome as any),
    executeReadQuery: vi.fn()
  };
}

describe("buildIntrospectSchemaResult (M3, REQ-002)", () => {
  it("delegates to the resolved connector's introspectSchema and returns the IR verbatim (AC-001)", async () => {
    const ir = createEmptySchemaIR("postgresql");
    ir.tables.push({
      name: "users",
      schema: "public",
      columns: [],
      primaryKey: null,
      foreignKeys: [],
      indexes: []
    });
    const connector = makeConnector(ir);
    const registry: ConnectionRegistry = {
      listConnections: vi.fn(),
      resolveConnector: vi.fn().mockResolvedValue({ status: "ok", connector })
    };

    const result = await buildIntrospectSchemaResult(registry, "mydb");

    expect(connector.introspectSchema).toHaveBeenCalledTimes(1);
    expect(connector.disconnect).toHaveBeenCalledTimes(1);
    expect(result.isError).toBeUndefined();
    expect(result.structuredContent).toEqual({ result: { status: "ok", schema: ir } });
  });

  it("returns a structured not-found error for an unregistered connectionId (AC-006)", async () => {
    const registry: ConnectionRegistry = {
      listConnections: vi.fn(),
      resolveConnector: vi.fn().mockResolvedValue({ status: "not_found" })
    };

    const result = await buildIntrospectSchemaResult(registry, "missing");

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

    const result = await buildIntrospectSchemaResult(registry, "mydb");

    expect(result.structuredContent).toEqual({ result: { status: "error", error: connErr } });
  });

  it("propagates a structured error returned by the connector's introspectSchema itself, and still disconnects", async () => {
    const connErr = createConnectorError("unknown", "boom");
    const connector = makeConnector(connErr);
    const registry: ConnectionRegistry = {
      listConnections: vi.fn(),
      resolveConnector: vi.fn().mockResolvedValue({ status: "ok", connector })
    };

    const result = await buildIntrospectSchemaResult(registry, "mydb");

    expect(result.structuredContent).toEqual({ result: { status: "error", error: connErr } });
    expect(connector.disconnect).toHaveBeenCalledTimes(1);
  });
});
