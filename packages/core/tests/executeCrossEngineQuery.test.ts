import { describe, expect, it } from "vitest";
import { executeCrossEngineQuery } from "../src/cross-engine/executeCrossEngineQuery.js";
import { isCrossEngineError } from "../src/cross-engine/types.js";
import type { CrossEngineSubquery } from "../src/cross-engine/types.js";
import { createConnectorError } from "../src/errors/ConnectorError.js";
import type {
  Connector,
  ExecuteReadQueryOutcome,
  IntrospectSchemaOutcome
} from "../src/connector/Connector.js";
import type { ColumnIR, NeutralColumnType, SchemaIR, TableIR } from "../src/schema/ir.js";

function column(name: string, neutralType: NeutralColumnType): ColumnIR {
  return { name, neutralType, nativeType: neutralType, nullable: true, defaultValue: null };
}

function table(name: string, columns: ColumnIR[]): TableIR {
  return { name, schema: null, columns, primaryKey: null, foreignKeys: [], indexes: [] };
}

function schemaIR(tables: TableIR[]): SchemaIR {
  return { engine: "postgresql", tables };
}

/** Builds a mock Connector that records every SQL string it was asked to run. */
function buildConnector(
  schemaOutcome: IntrospectSchemaOutcome,
  queryOutcome: ExecuteReadQueryOutcome
): { connector: Connector; calls: string[] } {
  const calls: string[] = [];
  const connector: Connector = {
    connect: async () => ({ status: "connected" }),
    disconnect: async () => {},
    introspectSchema: async () => schemaOutcome,
    executeReadQuery: async (sql: string) => {
      calls.push(sql);
      return queryOutcome;
    }
  };
  return { connector, calls };
}

const ordersSchema = schemaIR([table("orders", [column("customer_id", "integer")])]);
const customersSchema = schemaIR([table("customers", [column("id", "integer")])]);

describe("executeCrossEngineQuery", () => {
  it("AC-001: normal inner join merges matching rows with namespaced columns", async () => {
    const left = buildConnector(ordersSchema, {
      columns: ["customer_id", "amount"],
      rows: [
        [1, 100],
        [2, 200]
      ]
    });
    const right = buildConnector(customersSchema, {
      columns: ["id", "name"],
      rows: [
        [1, "Alice"],
        [3, "Carol"]
      ]
    });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id, amount FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT id, name FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(isCrossEngineError(result)).toBe(false);
    if (!isCrossEngineError(result)) {
      expect(result.columns).toEqual(["left.customer_id", "left.amount", "right.id", "right.name"]);
      expect(result.rows).toEqual([[1, 100, 1, "Alice"]]);
    }
  });

  it("AC-002: left join keeps every left row, nulling unmatched right columns", async () => {
    const left = buildConnector(ordersSchema, {
      columns: ["customer_id", "amount"],
      rows: [
        [1, 100],
        [2, 200]
      ]
    });
    const right = buildConnector(customersSchema, {
      columns: ["id", "name"],
      rows: [[1, "Alice"]]
    });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id, amount FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT id, name FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "left" });

    expect(isCrossEngineError(result)).toBe(false);
    if (!isCrossEngineError(result)) {
      expect(result.rows).toEqual([
        [1, 100, 1, "Alice"],
        [2, 200, null, null]
      ]);
    }
  });

  it("AC-003: a failing right subquery is reported as a structured partial-failure error, not merged", async () => {
    const rightConnectorError = createConnectorError("unreachable", "right host unreachable");
    const left = buildConnector(ordersSchema, {
      columns: ["customer_id", "amount"],
      rows: [[1, 100]]
    });
    const right = buildConnector(customersSchema, rightConnectorError);

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id, amount FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT id, name FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("subquery_failed");
      expect(result.failedSide).toBe("right");
      expect(result.connectorError).toBe(rightConnectorError);
    }
    // the left side's successful rows must never be returned alone (REQ-008)
    expect((result as { rows?: unknown[] }).rows).toBeUndefined();
  });

  it("AC-004: rejects before executing either subquery when join-key families are incompatible", async () => {
    const left = buildConnector(ordersSchema, { columns: ["customer_id"], rows: [[1]] });
    const right = buildConnector(schemaIR([table("customers", [column("code", "string")])]), {
      columns: ["code"],
      rows: [["1"]]
    });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT code FROM customers",
      joinKey: { joinKeyColumn: "code", joinKeySource: { table: "customers", column: "code" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("incompatible_join_key_types");
    }
    expect(left.calls).toEqual([]);
    expect(right.calls).toEqual([]);
  });

  it("AC-005: an explicit coercion directive allows merge via coercion-normalized comparison", async () => {
    const left = buildConnector(ordersSchema, { columns: ["customer_id"], rows: [[1]] });
    const right = buildConnector(schemaIR([table("customers", [column("code", "string")])]), {
      columns: ["code"],
      rows: [["1"]]
    });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT code FROM customers",
      joinKey: { joinKeyColumn: "code", joinKeySource: { table: "customers", column: "code" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], {
      type: "inner",
      coerce: "toString"
    });

    expect(isCrossEngineError(result)).toBe(false);
    if (!isCrossEngineError(result)) {
      expect(result.rows).toEqual([[1, "1"]]);
    }
  });

  it("AC-006: same family, different driver representation still matches via value normalization", async () => {
    const left = buildConnector(ordersSchema, { columns: ["customer_id"], rows: [["42"]] }); // Oracle-style string
    const right = buildConnector(customersSchema, { columns: ["id"], rows: [[42]] }); // PostgreSQL-style number

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT id FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(isCrossEngineError(result)).toBe(false);
    if (!isCrossEngineError(result)) {
      expect(result.rows).toEqual([["42", 42]]);
    }
  });

  it("AC-007: no matching rows is a well-formed empty result, not an error", async () => {
    const left = buildConnector(ordersSchema, { columns: ["customer_id"], rows: [[1]] });
    const right = buildConnector(customersSchema, { columns: ["id"], rows: [[99]] });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT id FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(isCrossEngineError(result)).toBe(false);
    if (!isCrossEngineError(result)) {
      expect(result.columns).toEqual(["left.customer_id", "right.id"]);
      expect(result.rows).toEqual([]);
    }
  });

  it("AC-008: diagnostics option reports per-engine pre-merge row counts", async () => {
    const left = buildConnector(ordersSchema, {
      columns: ["customer_id"],
      rows: [[1], [2], [3]]
    });
    const right = buildConnector(customersSchema, {
      columns: ["id"],
      rows: [[1]]
    });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT id FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], {
      type: "inner",
      diagnostics: true
    });

    expect(isCrossEngineError(result)).toBe(false);
    if (!isCrossEngineError(result)) {
      expect(result.diagnostics).toEqual({ leftRowCount: 3, rightRowCount: 1 });
    }
  });

  it("AC-009: a natural-language subquery string is forwarded byte-identical, with no NL processing", async () => {
    const nlInput = "고객 목록을 보여줘";
    const left = buildConnector(ordersSchema, { columns: ["customer_id"], rows: [[1]] });
    const right = buildConnector(customersSchema, { columns: ["id"], rows: [[1]] });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: nlInput,
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "SELECT id FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(left.calls).toEqual([nlInput]);
    expect(left.calls[0]).toBe(nlInput);
  });

  it("AC-010: each subquery's original SQL is forwarded independently — no SQL-level join is constructed", async () => {
    const leftSql = "SELECT customer_id FROM orders";
    const rightSql = "SELECT id FROM customers";
    const left = buildConnector(ordersSchema, { columns: ["customer_id"], rows: [[1]] });
    const right = buildConnector(customersSchema, { columns: ["id"], rows: [[1]] });

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: leftSql,
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: rightSql,
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(left.calls).toEqual([leftSql]);
    expect(right.calls).toEqual([rightSql]);
    expect(left.calls[0]).not.toContain("JOIN");
    expect(right.calls[0]).not.toContain("JOIN");
  });

  it("AC-011: an existing read-only-boundary rejection propagates unchanged as a subquery_failed error", async () => {
    const readOnlyViolation = createConnectorError(
      "read_only_violation",
      "DELETE FROM customers is not a read-only query"
    );
    const left = buildConnector(ordersSchema, { columns: ["customer_id"], rows: [[1]] });
    const right = buildConnector(customersSchema, readOnlyViolation);

    const leftSubquery: CrossEngineSubquery = {
      connector: left.connector,
      sql: "SELECT customer_id FROM orders",
      joinKey: { joinKeyColumn: "customer_id", joinKeySource: { table: "orders", column: "customer_id" } }
    };
    const rightSubquery: CrossEngineSubquery = {
      connector: right.connector,
      sql: "DELETE FROM customers",
      joinKey: { joinKeyColumn: "id", joinKeySource: { table: "customers", column: "id" } }
    };

    const result = await executeCrossEngineQuery([leftSubquery, rightSubquery], { type: "inner" });

    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("subquery_failed");
      expect(result.connectorError).toBe(readOnlyViolation);
      expect(result.connectorError?.reason).toBe("read_only_violation");
    }
  });
});
