import { describe, expect, it } from "vitest";
import { mapPgNativeType, buildPostgresSchemaIR } from "../src/schemaMapping.js";
import type {
  PgColumnRow,
  PgPrimaryKeyRow,
  PgForeignKeyRow,
  PgIndexRow
} from "../src/schemaMapping.js";

describe("mapPgNativeType (REQ-002 — neutral type classification)", () => {
  it.each([
    ["varchar", "string"],
    ["text", "string"],
    ["bpchar", "string"],
    ["int4", "integer"],
    ["int8", "integer"],
    ["int2", "integer"],
    ["serial", "integer"],
    ["float4", "float"],
    ["float8", "float"],
    ["numeric", "float"],
    ["bool", "boolean"],
    ["date", "date"],
    ["timestamp", "timestamp"],
    ["timestamptz", "timestamp"],
    ["bytea", "binary"],
    ["jsonb", "json"],
    ["json", "json"],
    ["some_exotic_enum_type", "unknown"]
  ])("maps pg native type %s -> %s", (native, expected) => {
    expect(mapPgNativeType(native)).toBe(expected);
  });
});

describe("buildPostgresSchemaIR (REQ-002, REQ-005 — full table/column/PK/FK/index inventory)", () => {
  const columns: PgColumnRow[] = [
    {
      table_schema: "public",
      table_name: "users",
      column_name: "id",
      udt_name: "int4",
      is_nullable: "NO",
      column_default: "nextval('users_id_seq'::regclass)"
    },
    {
      table_schema: "public",
      table_name: "users",
      column_name: "email",
      udt_name: "varchar",
      is_nullable: "NO",
      column_default: null
    },
    {
      table_schema: "public",
      table_name: "orders",
      column_name: "id",
      udt_name: "int4",
      is_nullable: "NO",
      column_default: null
    },
    {
      table_schema: "public",
      table_name: "orders",
      column_name: "user_id",
      udt_name: "int4",
      is_nullable: "NO",
      column_default: null
    }
  ];

  const primaryKeys: PgPrimaryKeyRow[] = [
    { table_schema: "public", table_name: "users", constraint_name: "users_pkey", column_name: "id", ordinal_position: 1 },
    { table_schema: "public", table_name: "orders", constraint_name: "orders_pkey", column_name: "id", ordinal_position: 1 }
  ];

  const foreignKeys: PgForeignKeyRow[] = [
    {
      table_schema: "public",
      table_name: "orders",
      constraint_name: "orders_user_id_fkey",
      column_name: "user_id",
      referenced_table: "users",
      referenced_column: "id"
    }
  ];

  const indexes: PgIndexRow[] = [
    { table_schema: "public", table_name: "users", index_name: "users_pkey", column_name: "id", is_unique: true },
    { table_schema: "public", table_name: "users", index_name: "users_email_idx", column_name: "email", is_unique: true }
  ];

  it("produces a SchemaIR tagged with engine=postgresql", () => {
    const ir = buildPostgresSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    expect(ir.engine).toBe("postgresql");
  });

  it("groups columns per table (REQ-002)", () => {
    const ir = buildPostgresSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    expect(ir.tables).toHaveLength(2);
    const users = ir.tables.find((t) => t.name === "users");
    expect(users?.columns.map((c) => c.name)).toEqual(["id", "email"]);
    expect(users?.columns[0]?.nativeType).toBe("int4");
    expect(users?.columns[0]?.neutralType).toBe("integer");
    expect(users?.columns[0]?.nullable).toBe(false);
    expect(users?.columns[1]?.nullable).toBe(false);
  });

  it("attaches the primary key per table", () => {
    const ir = buildPostgresSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    const orders = ir.tables.find((t) => t.name === "orders");
    expect(orders?.primaryKey).toEqual({ name: "orders_pkey", columns: ["id"] });
  });

  it("attaches foreign keys referencing another table", () => {
    const ir = buildPostgresSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    const orders = ir.tables.find((t) => t.name === "orders");
    expect(orders?.foreignKeys).toEqual([
      {
        name: "orders_user_id_fkey",
        columns: ["user_id"],
        referencedTable: "users",
        referencedColumns: ["id"]
      }
    ]);
  });

  it("attaches indexes including uniqueness", () => {
    const ir = buildPostgresSchemaIR(columns, primaryKeys, foreignKeys, indexes);
    const users = ir.tables.find((t) => t.name === "users");
    expect(users?.indexes).toEqual([
      { name: "users_pkey", columns: ["id"], unique: true },
      { name: "users_email_idx", columns: ["email"], unique: true }
    ]);
  });

  it("a table with no PK/FK/index rows gets null/empty, not undefined (engine-neutral shape)", () => {
    const soloTableColumns: PgColumnRow[] = [
      { table_schema: "public", table_name: "logs", column_name: "msg", udt_name: "text", is_nullable: "YES", column_default: null }
    ];
    const ir = buildPostgresSchemaIR(soloTableColumns, [], [], []);
    const logs = ir.tables.find((t) => t.name === "logs");
    expect(logs?.primaryKey).toBeNull();
    expect(logs?.foreignKeys).toEqual([]);
    expect(logs?.indexes).toEqual([]);
  });
});
