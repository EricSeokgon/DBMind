import { describe, expect, it } from "vitest";
import { createEmptySchemaIR } from "../src/schema/ir.js";
import type { ColumnIR, SchemaIR, TableIR } from "../src/schema/ir.js";

describe("Schema IR (REQ-002)", () => {
  it("createEmptySchemaIR returns an empty table list for the given engine", () => {
    const ir = createEmptySchemaIR("postgresql");
    expect(ir).toEqual({ engine: "postgresql", tables: [] });
  });

  it("createEmptySchemaIR supports the oracle engine tag", () => {
    const ir = createEmptySchemaIR("oracle");
    expect(ir.engine).toBe("oracle");
    expect(ir.tables).toHaveLength(0);
  });

  it("TableIR structurally carries columns/PK/FK/indexes (engine-neutral shape)", () => {
    const column: ColumnIR = {
      name: "id",
      neutralType: "integer",
      nativeType: "int4",
      nullable: false,
      defaultValue: null
    };
    const table: TableIR = {
      name: "users",
      schema: "public",
      columns: [column],
      primaryKey: { name: "users_pkey", columns: ["id"] },
      foreignKeys: [],
      indexes: [{ name: "users_pkey_idx", columns: ["id"], unique: true }]
    };
    const ir: SchemaIR = { engine: "postgresql", tables: [table] };
    expect(ir.tables[0]?.columns[0]?.nativeType).toBe("int4");
    expect(ir.tables[0]?.primaryKey?.columns).toEqual(["id"]);
  });
});
