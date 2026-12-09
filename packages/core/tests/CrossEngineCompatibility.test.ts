import { describe, expect, it } from "vitest";
import {
  checkJoinKeyCompatibility,
  familyOf,
  resolveJoinKeyType
} from "../src/cross-engine/compatibility.js";
import { isCrossEngineError } from "../src/cross-engine/types.js";
import { createConnectorError } from "../src/errors/ConnectorError.js";
import type { Connector, IntrospectSchemaOutcome } from "../src/connector/Connector.js";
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

function mockConnector(schemaOutcome: IntrospectSchemaOutcome): Connector {
  return {
    connect: async () => ({ status: "connected" }),
    disconnect: async () => {},
    introspectSchema: async () => schemaOutcome,
    executeReadQuery: async () => ({ columns: [], rows: [] })
  };
}

describe("familyOf (spec.md §5 family table)", () => {
  it.each<[NeutralColumnType, string]>([
    ["integer", "numeric"],
    ["float", "numeric"],
    ["string", "textual"],
    ["date", "temporal"],
    ["timestamp", "temporal"],
    ["boolean", "boolean"],
    ["binary", "opaque"],
    ["json", "opaque"],
    ["unknown", "opaque"]
  ])("maps %s to the %s family", (type, expected) => {
    expect(familyOf(type)).toBe(expected);
  });
});

describe("resolveJoinKeyType (REQ-009)", () => {
  it("resolves the neutralType for an existing table/column", async () => {
    const connector = mockConnector(schemaIR([table("customers", [column("id", "integer")])]));
    const result = await resolveJoinKeyType(connector, { table: "customers", column: "id" }, "left");
    expect(isCrossEngineError(result)).toBe(false);
    if (!isCrossEngineError(result)) {
      expect(result.neutralType).toBe("integer");
    }
  });

  it("returns a structured join_key_not_found error when the table is missing", async () => {
    const connector = mockConnector(schemaIR([]));
    const result = await resolveJoinKeyType(connector, { table: "ghost", column: "id" }, "left");
    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("join_key_not_found");
    }
  });

  it("returns a structured join_key_not_found error when the column is missing", async () => {
    const connector = mockConnector(schemaIR([table("customers", [column("id", "integer")])]));
    const result = await resolveJoinKeyType(connector, { table: "customers", column: "ghost" }, "right");
    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("join_key_not_found");
    }
  });

  it("propagates an introspectSchema connector error as a structured join_key_not_found error", async () => {
    const connectorError = createConnectorError("unreachable", "host down");
    const connector = mockConnector(connectorError);
    const result = await resolveJoinKeyType(connector, { table: "customers", column: "id" }, "right");
    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("join_key_not_found");
      expect(result.failedSide).toBe("right");
      expect(result.connectorError).toBe(connectorError);
    }
  });
});

describe("checkJoinKeyCompatibility (REQ-010, REQ-012 — AC-004, AC-005)", () => {
  it("AC-004: rejects when the two join keys belong to different compatibility families", async () => {
    const left = mockConnector(schemaIR([table("orders", [column("customer_id", "integer")])]));
    const right = mockConnector(schemaIR([table("customers", [column("code", "string")])]));

    const result = await checkJoinKeyCompatibility(
      left,
      { table: "orders", column: "customer_id" },
      right,
      { table: "customers", column: "code" }
    );

    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("incompatible_join_key_types");
    }
  });

  it("rejects when both sides resolve to the same opaque type (REQ-010)", async () => {
    const left = mockConnector(schemaIR([table("a", [column("payload", "json")])]));
    const right = mockConnector(schemaIR([table("b", [column("payload", "json")])]));

    const result = await checkJoinKeyCompatibility(
      left,
      { table: "a", column: "payload" },
      right,
      { table: "b", column: "payload" }
    );

    expect(isCrossEngineError(result)).toBe(true);
    if (isCrossEngineError(result)) {
      expect(result.reason).toBe("incompatible_join_key_types");
    }
  });

  it("accepts same-family combinations (integer ~ float)", async () => {
    const left = mockConnector(schemaIR([table("a", [column("amount", "integer")])]));
    const right = mockConnector(schemaIR([table("b", [column("amount", "float")])]));

    const result = await checkJoinKeyCompatibility(
      left,
      { table: "a", column: "amount" },
      right,
      { table: "b", column: "amount" }
    );

    expect(isCrossEngineError(result)).toBe(false);
  });

  it("AC-005: an explicit coercion directive bypasses the family-incompatibility rejection", async () => {
    const left = mockConnector(schemaIR([table("orders", [column("customer_id", "integer")])]));
    const right = mockConnector(schemaIR([table("customers", [column("code", "string")])]));

    const result = await checkJoinKeyCompatibility(
      left,
      { table: "orders", column: "customer_id" },
      right,
      { table: "customers", column: "code" },
      "toString"
    );

    expect(isCrossEngineError(result)).toBe(false);
  });
});
