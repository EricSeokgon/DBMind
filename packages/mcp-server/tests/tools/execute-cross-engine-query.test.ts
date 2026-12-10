import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import type { Connector, ExecuteReadQueryOutcome, IntrospectSchemaOutcome } from "@dbmind/core";
import { createConnectorError } from "@dbmind/core";
import type { ConnectionRegistry } from "../../src/registry/ConnectionRegistry.js";
import { buildExecuteCrossEngineQueryResult } from "../../src/tools/execute-cross-engine-query.js";
import { executeCrossEngineQueryInputShape } from "../../src/schemas/connections.js";

/** Builds a mock Connector with a controlled introspectSchema()/executeReadQuery() outcome, spy-wrapped (M4). */
function makeConnector(schemaOutcome: IntrospectSchemaOutcome, queryOutcome: ExecuteReadQueryOutcome): Connector {
  return {
    connect: vi.fn(),
    disconnect: vi.fn().mockResolvedValue(undefined),
    introspectSchema: vi.fn().mockResolvedValue(schemaOutcome),
    executeReadQuery: vi.fn().mockResolvedValue(queryOutcome)
  };
}

const ordersSchema: IntrospectSchemaOutcome = {
  engine: "postgresql",
  tables: [
    {
      name: "orders",
      schema: null,
      columns: [{ name: "customer_id", neutralType: "integer", nativeType: "integer", nullable: true, defaultValue: null }],
      primaryKey: null,
      foreignKeys: [],
      indexes: []
    }
  ]
};

const customersSchema: IntrospectSchemaOutcome = {
  engine: "oracle",
  tables: [
    {
      name: "customers",
      schema: null,
      columns: [{ name: "id", neutralType: "integer", nativeType: "NUMBER", nullable: true, defaultValue: null }],
      primaryKey: null,
      foreignKeys: [],
      indexes: []
    }
  ]
};

/** customers.id is textual, incompatible with orders.customer_id's numeric family (AC-005). */
const incompatibleCustomersSchema: IntrospectSchemaOutcome = {
  engine: "oracle",
  tables: [
    {
      name: "customers",
      schema: null,
      columns: [{ name: "id", neutralType: "string", nativeType: "VARCHAR2", nullable: true, defaultValue: null }],
      primaryKey: null,
      foreignKeys: [],
      indexes: []
    }
  ]
};

function leftInput(sql = "SELECT customer_id, amount FROM orders") {
  return {
    connectionId: "pg-conn",
    sql,
    joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
  };
}

function rightInput(sql = "SELECT id, name FROM customers") {
  return {
    connectionId: "ora-conn",
    sql,
    joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
  };
}

function makeRegistry(byConnectionId: Record<string, Awaited<ReturnType<ConnectionRegistry["resolveConnector"]>>>): ConnectionRegistry {
  return {
    listConnections: vi.fn(),
    resolveConnector: vi.fn(async (connectionId: string) => byConnectionId[connectionId] ?? { status: "not_found" })
  };
}

describe("buildExecuteCrossEngineQueryResult (M4, REQ-001..REQ-007)", () => {
  it("AC-001: resolves both connectionIds and delegates to executeCrossEngineQuery for an inner join", async () => {
    const left = makeConnector(ordersSchema, {
      columns: ["customer_id", "amount"],
      rows: [
        [1, 100],
        [2, 200]
      ]
    });
    const right = makeConnector(customersSchema, {
      columns: ["id", "name"],
      rows: [[1, "Alice"]]
    });
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "ok", connector: right }
    });

    const result = await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    expect(registry.resolveConnector).toHaveBeenCalledWith("pg-conn");
    expect(registry.resolveConnector).toHaveBeenCalledWith("ora-conn");
    expect(left.executeReadQuery).toHaveBeenCalledWith("SELECT customer_id, amount FROM orders");
    expect(right.executeReadQuery).toHaveBeenCalledWith("SELECT id, name FROM customers");
    expect(result.structuredContent).toEqual({
      result: {
        status: "ok",
        columns: ["left.customer_id", "left.amount", "right.id", "right.name"],
        rows: [[1, 100, 1, "Alice"]]
      }
    });
  });

  it("AC-002: left join + diagnostics passes through core's diagnostics unchanged", async () => {
    const left = makeConnector(ordersSchema, {
      columns: ["customer_id", "amount"],
      rows: [
        [1, 100],
        [2, 200]
      ]
    });
    const right = makeConnector(customersSchema, {
      columns: ["id", "name"],
      rows: [[1, "Alice"]]
    });
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "ok", connector: right }
    });

    const result = await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], {
      type: "left",
      diagnostics: true
    });

    expect(result.structuredContent).toEqual({
      result: {
        status: "ok",
        columns: ["left.customer_id", "left.amount", "right.id", "right.name"],
        rows: [
          [1, 100, 1, "Alice"],
          [2, 200, null, null]
        ],
        diagnostics: { leftRowCount: 2, rightRowCount: 1 }
      }
    });
  });

  it("AC-003: left connectionId not registered — core not invoked, error identifies left", async () => {
    const right = makeConnector(customersSchema, { columns: ["id", "name"], rows: [] });
    const registry = makeRegistry({
      "ora-conn": { status: "ok", connector: right }
    });

    const result = await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    expect(right.executeReadQuery).not.toHaveBeenCalled();
    expect(result.structuredContent).toMatchObject({
      result: {
        status: "error",
        error: { source: "connection_resolution", side: "left", error: { reason: "not_connected" } }
      }
    });
  });

  it("AC-004: right connectionId resolution errors — core not invoked, error identifies right with the original ConnectorError", async () => {
    const left = makeConnector(ordersSchema, { columns: ["customer_id", "amount"], rows: [] });
    const connErr = createConnectorError("unreachable", "host down");
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "error", error: connErr }
    });

    const result = await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    expect(left.executeReadQuery).not.toHaveBeenCalled();
    expect(result.structuredContent).toEqual({
      result: {
        status: "error",
        error: { source: "connection_resolution", side: "right", error: connErr }
      }
    });
  });

  it("AC-005: both connections resolve but core returns a CrossEngineError — passed through unmodified", async () => {
    const left = makeConnector(ordersSchema, { columns: ["customer_id", "amount"], rows: [[1, 100]] });
    const right = makeConnector(incompatibleCustomersSchema, { columns: ["id", "name"], rows: [["1", "Alice"]] });
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "ok", connector: right }
    });

    const result = await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    expect(result.structuredContent).toMatchObject({
      result: {
        status: "error",
        error: {
          source: "core",
          error: { status: "error", reason: "incompatible_join_key_types" }
        }
      }
    });
  });

  it("AC-006: on normal completion, both resolved connectors are disconnected exactly once", async () => {
    const left = makeConnector(ordersSchema, { columns: ["customer_id", "amount"], rows: [[1, 100]] });
    const right = makeConnector(customersSchema, { columns: ["id", "name"], rows: [[1, "Alice"]] });
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "ok", connector: right }
    });

    await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    expect(left.disconnect).toHaveBeenCalledTimes(1);
    expect(right.disconnect).toHaveBeenCalledTimes(1);
  });

  it("AC-007: on a core error, both resolved connectors are still disconnected exactly once", async () => {
    const left = makeConnector(ordersSchema, { columns: ["customer_id", "amount"], rows: [[1, 100]] });
    const right = makeConnector(incompatibleCustomersSchema, { columns: ["id", "name"], rows: [["1", "Alice"]] });
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "ok", connector: right }
    });

    await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    expect(left.disconnect).toHaveBeenCalledTimes(1);
    expect(right.disconnect).toHaveBeenCalledTimes(1);
  });

  it("AC-008: on a partial resolution failure, only the resolved connector is disconnected", async () => {
    const right = makeConnector(customersSchema, { columns: ["id", "name"], rows: [] });
    const registry = makeRegistry({
      "ora-conn": { status: "ok", connector: right }
    });

    await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    expect(right.disconnect).toHaveBeenCalledTimes(1);
  });

  it("AC-011: a DDL/DML subquery still propagates through the existing read-only boundary as a core subquery_failed error", async () => {
    const roViolation = createConnectorError("read_only_violation", "DELETE is not allowed");
    const left = makeConnector(ordersSchema, roViolation);
    const right = makeConnector(customersSchema, { columns: ["id", "name"], rows: [] });
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "ok", connector: right }
    });

    const result = await buildExecuteCrossEngineQueryResult(registry, [leftInput("DELETE FROM orders"), rightInput()], {
      type: "inner"
    });

    expect(result.structuredContent).toMatchObject({
      result: {
        status: "error",
        error: {
          source: "core",
          error: { status: "error", reason: "subquery_failed", failedSide: "left", connectorError: roViolation }
        }
      }
    });
    expect(left.disconnect).toHaveBeenCalledTimes(1);
    expect(right.disconnect).toHaveBeenCalledTimes(1);
  });

  it("AC-012: no raw credential field appears anywhere in the response payload", async () => {
    const left = makeConnector(ordersSchema, { columns: ["customer_id", "amount"], rows: [[1, 100]] });
    const right = makeConnector(customersSchema, { columns: ["id", "name"], rows: [[1, "Alice"]] });
    const registry = makeRegistry({
      "pg-conn": { status: "ok", connector: left },
      "ora-conn": { status: "ok", connector: right }
    });

    const result = await buildExecuteCrossEngineQueryResult(registry, [leftInput(), rightInput()], { type: "inner" });

    const serialized = JSON.stringify(result.structuredContent).toLowerCase();
    expect(serialized).not.toMatch(/password|apikey|api_key|secret/);
  });
});

describe("executeCrossEngineQueryInputShape (M1, REQ-009, REQ-012)", () => {
  const schema = z.object(executeCrossEngineQueryInputShape);

  it("AC-009: rejects a subqueries array of length 1 or 3 at the schema level", () => {
    const one = schema.safeParse({ subqueries: [leftInput()], join: { type: "inner" } });
    expect(one.success).toBe(false);

    const three = schema.safeParse({
      subqueries: [leftInput(), rightInput(), leftInput()],
      join: { type: "inner" }
    });
    expect(three.success).toBe(false);
  });

  it("AC-009b: rejects a non-string connectionId (a Connector-shaped object) at the schema level", () => {
    const maliciousLeft = {
      ...leftInput(),
      connectionId: { connect: () => {}, disconnect: () => {}, executeReadQuery: () => {} }
    };
    const result = schema.safeParse({ subqueries: [maliciousLeft, rightInput()], join: { type: "inner" } });
    expect(result.success).toBe(false);
  });

  it("accepts a well-formed 2-tuple input (control case for AC-009/AC-009b)", () => {
    const result = schema.safeParse({ subqueries: [leftInput(), rightInput()], join: { type: "inner" } });
    expect(result.success).toBe(true);
  });
});
