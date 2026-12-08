import { describe, expect, it, vi, beforeEach } from "vitest";
import { isConnectorError, isConnectionSuccess } from "@dbmind/core";
import type { ConnectionConfig } from "@dbmind/core";

// Mock the `pg` module so these are unit tests against the adapter's logic,
// not an integration test requiring a live PostgreSQL server (none guaranteed
// in this environment).
const mockConnect = vi.fn();
const mockEnd = vi.fn();
const mockRelease = vi.fn();
const mockQuery = vi.fn();

vi.mock("pg", () => {
  return {
    Pool: vi.fn().mockImplementation(() => ({
      connect: mockConnect,
      end: mockEnd,
      query: mockQuery
    }))
  };
});

const { PostgresConnector } = await import("../src/PostgresConnector.js");

const validConfig: ConnectionConfig = {
  host: "localhost",
  port: 5432,
  user: "testuser",
  password: "testpass",
  database: "testdb"
};

describe("PostgresConnector.connect / disconnect (M2, REQ-004)", () => {
  beforeEach(() => {
    mockConnect.mockReset();
    mockEnd.mockReset();
    mockRelease.mockReset();
    mockQuery.mockReset();
  });

  it("connect() resolves to connected status on successful client acquisition (AC-001)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    const connector = new PostgresConnector();

    const outcome = await connector.connect(validConfig);

    expect(isConnectionSuccess(outcome)).toBe(true);
    expect(mockRelease).toHaveBeenCalledTimes(1);
  });

  it("connect() surfaces a structured auth_failed error on invalid credentials (AC-005, REQ-007)", async () => {
    const authError = new Error("password authentication failed for user \"testuser\"");
    (authError as NodeJS.ErrnoException).code = "28P01";
    mockConnect.mockRejectedValue(authError);
    const connector = new PostgresConnector();

    const outcome = await connector.connect(validConfig);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("auth_failed");
    }
  });

  it("connect() surfaces a structured unreachable error when the host cannot be reached (AC-006, REQ-007)", async () => {
    const netError = new Error("connect ECONNREFUSED 127.0.0.1:5432");
    (netError as NodeJS.ErrnoException).code = "ECONNREFUSED";
    mockConnect.mockRejectedValue(netError);
    const connector = new PostgresConnector();

    const outcome = await connector.connect(validConfig);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("unreachable");
    }
  });

  it("connect() does NOT throw an unhandled exception on failure (REQ-007)", async () => {
    mockConnect.mockRejectedValue(new Error("boom"));
    const connector = new PostgresConnector();

    await expect(connector.connect(validConfig)).resolves.toBeDefined();
  });

  it("disconnect() closes the pool when connected", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockEnd.mockResolvedValue(undefined);
    const connector = new PostgresConnector();
    await connector.connect(validConfig);

    await connector.disconnect();

    expect(mockEnd).toHaveBeenCalledTimes(1);
  });

  it("disconnect() is a no-op when never connected (does not throw)", async () => {
    const connector = new PostgresConnector();
    await expect(connector.disconnect()).resolves.toBeUndefined();
    expect(mockEnd).not.toHaveBeenCalled();
  });
});

describe("PostgresConnector.introspectSchema (M4, REQ-002, REQ-005)", () => {
  beforeEach(() => {
    mockConnect.mockReset();
    mockEnd.mockReset();
    mockRelease.mockReset();
    mockQuery.mockReset();
  });

  it("returns a structured not_connected error when called before connect()", async () => {
    const connector = new PostgresConnector();
    const outcome = await connector.introspectSchema();
    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_connected");
    }
  });

  it("issues 4 metadata queries and maps them into an engine-neutral SchemaIR", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery
      .mockResolvedValueOnce({
        rows: [
          {
            table_schema: "public",
            table_name: "users",
            column_name: "id",
            udt_name: "int4",
            is_nullable: "NO",
            column_default: null
          }
        ]
      })
      .mockResolvedValueOnce({
        rows: [{ table_schema: "public", table_name: "users", constraint_name: "users_pkey", column_name: "id", ordinal_position: 1 }]
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const outcome = await connector.introspectSchema();

    expect(mockQuery).toHaveBeenCalledTimes(4);
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.engine).toBe("postgresql");
      expect(outcome.tables).toHaveLength(1);
      expect(outcome.tables[0]?.name).toBe("users");
      expect(outcome.tables[0]?.primaryKey).toEqual({ name: "users_pkey", columns: ["id"] });
    }
  });

  it("surfaces a structured error (not an unhandled exception) when a metadata query fails", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery.mockRejectedValue(new Error("relation does not exist"));

    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const outcome = await connector.introspectSchema();

    expect(isConnectorError(outcome)).toBe(true);
  });
});

describe("PostgresConnector.executeReadQuery (M5, REQ-006, REQ-009)", () => {
  beforeEach(() => {
    mockConnect.mockReset();
    mockEnd.mockReset();
    mockRelease.mockReset();
    mockQuery.mockReset();
  });

  it("returns a structured not_connected error when called before connect()", async () => {
    const connector = new PostgresConnector();
    const outcome = await connector.executeReadQuery("SELECT 1");
    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_connected");
    }
  });

  it("routes a valid SELECT to pg and returns normalized row/column results (AC-004)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery.mockResolvedValue({
      fields: [{ name: "id" }, { name: "email" }],
      rows: [{ id: 1, email: "a@b.com" }]
    });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);

    const outcome = await connector.executeReadQuery("SELECT id, email FROM users");

    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.columns).toEqual(["id", "email"]);
      expect(outcome.rows).toEqual([[1, "a@b.com"]]);
    }
  });

  it("rejects a DDL/DML statement without executing it (AC-007, REQ-009)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);

    const outcome = await connector.executeReadQuery("DROP TABLE users");

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("read_only_violation");
    }
    // the read-only boundary MUST reject before the driver is ever invoked
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("surfaces a structured error (not an unhandled exception) when the query itself fails", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery.mockRejectedValue(new Error("relation \"missing\" does not exist"));
    const connector = new PostgresConnector();
    await connector.connect(validConfig);

    const outcome = await connector.executeReadQuery("SELECT * FROM missing");

    expect(isConnectorError(outcome)).toBe(true);
  });
});
