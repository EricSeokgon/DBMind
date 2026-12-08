import { describe, expect, it } from "vitest";
import { mapOracleNativeType, buildOracleSchemaIR } from "../src/schemaMapping.js";
import type {
  OracleColumnRow,
  OraclePrimaryKeyRow,
  OracleForeignKeyRow,
  OracleIndexRow
} from "../src/schemaMapping.js";

describe("mapOracleNativeType (REQ-002 — neutral type classification)", () => {
  it.each([
    ["VARCHAR2", undefined, "string"],
    ["NVARCHAR2", undefined, "string"],
    ["CHAR", undefined, "string"],
    ["CLOB", undefined, "string"],
    ["NUMBER", 0, "integer"],
    ["NUMBER", 2, "float"],
    ["NUMBER", null, "float"],
    ["FLOAT", undefined, "float"],
    ["BINARY_DOUBLE", undefined, "float"],
    ["DATE", undefined, "timestamp"],
    ["TIMESTAMP", undefined, "timestamp"],
    ["TIMESTAMP(6) WITH TIME ZONE", undefined, "timestamp"],
    ["RAW", undefined, "binary"],
    ["BLOB", undefined, "binary"],
    ["XMLTYPE", undefined, "unknown"]
  ])("maps oracle native type %s (dataScale=%s) -> %s", (native, scale, expected) => {
    expect(mapOracleNativeType(native as string, scale as number | null | undefined)).toBe(expected);
  });
});

describe("buildOracleSchemaIR (REQ-002, REQ-005)", () => {
  const columns: OracleColumnRow[] = [
    { owner: "APP", table_name: "USERS", column_name: "ID", data_type: "NUMBER", data_scale: 0, nullable: "N", data_default: null },
    { owner: "APP", table_name: "USERS", column_name: "EMAIL", data_type: "VARCHAR2", data_scale: null, nullable: "N", data_default: null },
    { owner: "APP", table_name: "ORDERS", column_name: "ID", data_type: "NUMBER", data_scale: 0, nullable: "N", data_default: null },
    { owner: "APP", table_name: "ORDERS", column_name: "USER_ID", data_type: "NUMBER", data_scale: 0, nullable: "N", data_default: null }
  ];

  const primaryKeys: OraclePrimaryKeyRow[] = [
    { owner: "APP", table_name: "USERS", constraint_name: "USERS_PK", column_name: "ID", position: 1 },
    { owner: "APP", table_name: "ORDERS", constraint_name: "ORDERS_PK", column_name: "ID", position: 1 }
  ];

  const foreignKeys: OracleForeignKeyRow[] = [
    {
      owner: "APP",
      table_name: "ORDERS",
      constraint_name: "ORDERS_USER_FK",
      column_name: "USER_ID",
      referenced_table: "USERS",
      referenced_column: "ID"
    }
  ];

  const indexes: OracleIndexRow[] = [
    { owner: "APP", table_name: "USERS", index_name: "USERS_PK", column_name: "ID", is_unique: true },
    { owner: "APP", table_name: "USERS", index_name: "USERS_EMAIL_IDX", column_name: "EMAIL", is_unique: true }
  ];

  it("produces a SchemaIR tagged with engine=oracle", () => {
    const ir = buildOracleSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    expect(ir.engine).toBe("oracle");
  });

  it("groups columns per table, mapping NUMBER(scale=0) to integer", () => {
    const ir = buildOracleSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    const users = ir.tables.find((t) => t.name === "USERS");
    expect(users?.columns.map((c) => c.name)).toEqual(["ID", "EMAIL"]);
    expect(users?.columns[0]?.neutralType).toBe("integer");
    expect(users?.columns[0]?.nativeType).toBe("NUMBER");
    expect(users?.columns[1]?.neutralType).toBe("string");
  });

  it("attaches the primary key per table", () => {
    const ir = buildOracleSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    const orders = ir.tables.find((t) => t.name === "ORDERS");
    expect(orders?.primaryKey).toEqual({ name: "ORDERS_PK", columns: ["ID"] });
  });

  it("attaches foreign keys referencing another table", () => {
    const ir = buildOracleSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    const orders = ir.tables.find((t) => t.name === "ORDERS");
    expect(orders?.foreignKeys).toEqual([
      { name: "ORDERS_USER_FK", columns: ["USER_ID"], referencedTable: "USERS", referencedColumns: ["ID"] }
    ]);
  });

  it("attaches indexes including uniqueness", () => {
    const ir = buildOracleSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    const users = ir.tables.find((t) => t.name === "USERS");
    expect(users?.indexes).toEqual([
      { name: "USERS_PK", columns: ["ID"], unique: true },
      { name: "USERS_EMAIL_IDX", columns: ["EMAIL"], unique: true }
    ]);
  });

  it("a table with no PK/FK/index rows gets null/empty, not undefined (engine-neutral shape)", () => {
    const soloTableColumns: OracleColumnRow[] = [
      { owner: "APP", table_name: "LOGS", column_name: "MSG", data_type: "CLOB", data_scale: null, nullable: "Y", data_default: null }
    ];
    const ir = buildOracleSchemaIR(soloTableColumns, [], [], []);
    const logs = ir.tables.find((t) => t.name === "LOGS");
    expect(logs?.primaryKey).toBeNull();
    expect(logs?.foreignKeys).toEqual([]);
    expect(logs?.indexes).toEqual([]);
  });
});
