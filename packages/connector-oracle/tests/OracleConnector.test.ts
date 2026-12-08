import { describe, expect, it, vi, beforeEach } from "vitest";
import { isConnectorError, isConnectionSuccess } from "@dbmind/core";
import type { ConnectionConfig } from "@dbmind/core";

// Mock `oracledb` so these are unit tests against the adapter's logic, not an
// integration test requiring a live Oracle server (none guaranteed in this
// environment). Thin mode requires no Instant Client / native binding, so a
// mock here faithfully represents what Thin mode's JS-only surface looks like.
const mockGetConnection = vi.fn();
const mockClose = vi.fn();
const mockExecute = vi.fn();

vi.mock("oracledb", () => {
  return {
    default: {
      getConnection: mockGetConnection,
      OUT_FORMAT_OBJECT: 4002
    },
    getConnection: mockGetConnection,
    OUT_FORMAT_OBJECT: 4002
  };
});

const { OracleConnector } = await import("../src/OracleConnector.js");

const validConfig: ConnectionConfig = {
  host: "localhost",
  port: 1521,
  user: "testuser",
  password: "testpass",
  database: "ORCLPDB1"
};

describe("OracleConnector.connect / disconnect (M3, REQ-003, Thin mode)", () => {
  beforeEach(() => {
    mockGetConnection.mockReset();
    mockClose.mockReset();
    mockExecute.mockReset();
  });

  it("connect() resolves to connected status on successful connection acquisition (AC-002)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    const connector = new OracleConnector();

    const outcome = await connector.connect(validConfig);

    expect(isConnectionSuccess(outcome)).toBe(true);
  });

  it("connect() builds an easy-connect connectString from host/port/database with a bounded default timeout (M6, REQ-003)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    const connector = new OracleConnector();

    await connector.connect(validConfig);

    expect(mockGetConnection).toHaveBeenCalledWith(
      expect.objectContaining({
        user: "testuser",
        password: "testpass",
        connectString: "localhost:1521/ORCLPDB1?connect_timeout=5"
      })
    );
  });

  it("connect() honors a custom connectTimeoutMs in the easy-connect connectString (M6, REQ-003)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    const connector = new OracleConnector();

    await connector.connect({ ...validConfig, connectTimeoutMs: 12000 });

    expect(mockGetConnection).toHaveBeenCalledWith(
      expect.objectContaining({ connectString: "localhost:1521/ORCLPDB1?connect_timeout=12" })
    );
  });

  it("connect() surfaces a structured auth_failed error on invalid credentials (AC-005, REQ-007)", async () => {
    const authError = new Error("ORA-01017: invalid username/password; logon denied");
    mockGetConnection.mockRejectedValue(authError);
    const connector = new OracleConnector();

    const outcome = await connector.connect(validConfig);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("auth_failed");
    }
  });

  it("connect() surfaces a structured unreachable error when the listener cannot be reached (AC-006, REQ-007)", async () => {
    const netError = new Error("ORA-12541: TNS:no listener");
    mockGetConnection.mockRejectedValue(netError);
    const connector = new OracleConnector();

    const outcome = await connector.connect(validConfig);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("unreachable");
    }
  });

  it("connect() does NOT throw an unhandled exception on failure (REQ-007)", async () => {
    mockGetConnection.mockRejectedValue(new Error("boom"));
    const connector = new OracleConnector();

    await expect(connector.connect(validConfig)).resolves.toBeDefined();
  });

  it("disconnect() closes the connection when connected", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockClose.mockResolvedValue(undefined);
    const connector = new OracleConnector();
    await connector.connect(validConfig);

    await connector.disconnect();

    expect(mockClose).toHaveBeenCalledTimes(1);
  });

  it("disconnect() is a no-op when never connected (does not throw)", async () => {
    const connector = new OracleConnector();
    await expect(connector.disconnect()).resolves.toBeUndefined();
    expect(mockClose).not.toHaveBeenCalled();
  });
});

describe("OracleConnector.introspectSchema (M4, REQ-002, REQ-005)", () => {
  beforeEach(() => {
    mockGetConnection.mockReset();
    mockClose.mockReset();
    mockExecute.mockReset();
  });

  it("returns a structured not_connected error when called before connect()", async () => {
    const connector = new OracleConnector();
    const outcome = await connector.introspectSchema();
    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_connected");
    }
  });

  it("issues 4 metadata queries and maps them into an engine-neutral SchemaIR", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute
      .mockResolvedValueOnce({
        rows: [
          { OWNER: "APP", TABLE_NAME: "USERS", COLUMN_NAME: "ID", DATA_TYPE: "NUMBER", DATA_SCALE: 0, NULLABLE: "N", DATA_DEFAULT: null }
        ]
      })
      .mockResolvedValueOnce({
        rows: [{ OWNER: "APP", TABLE_NAME: "USERS", CONSTRAINT_NAME: "USERS_PK", COLUMN_NAME: "ID", POSITION: 1 }]
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const outcome = await connector.introspectSchema();

    expect(mockExecute).toHaveBeenCalledTimes(4);
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.engine).toBe("oracle");
      expect(outcome.tables).toHaveLength(1);
      expect(outcome.tables[0]?.name).toBe("USERS");
      expect(outcome.tables[0]?.primaryKey).toEqual({ name: "USERS_PK", columns: ["ID"] });
    }
  });

  it("surfaces a structured error (not an unhandled exception) when a metadata query fails", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute.mockRejectedValue(new Error("ORA-00942: table or view does not exist"));

    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const outcome = await connector.introspectSchema();

    expect(isConnectorError(outcome)).toBe(true);
  });
});

describe("OracleConnector.executeReadQuery (M5, REQ-006, REQ-009)", () => {
  beforeEach(() => {
    mockGetConnection.mockReset();
    mockClose.mockReset();
    mockExecute.mockReset();
  });

  it("returns a structured not_connected error when called before connect()", async () => {
    const connector = new OracleConnector();
    const outcome = await connector.executeReadQuery("SELECT 1 FROM dual");
    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_connected");
    }
  });

  it("routes a valid SELECT to oracledb and returns normalized row/column results (AC-004)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute.mockResolvedValue({
      metaData: [{ name: "ID" }, { name: "EMAIL" }],
      rows: [[1, "a@b.com"]]
    });
    const connector = new OracleConnector();
    await connector.connect(validConfig);

    const outcome = await connector.executeReadQuery("SELECT id, email FROM users");

    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.columns).toEqual(["ID", "EMAIL"]);
      expect(outcome.rows).toEqual([[1, "a@b.com"]]);
    }
  });

  it("rejects a DDL/DML statement without executing it (AC-007, REQ-009)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    const connector = new OracleConnector();
    await connector.connect(validConfig);

    const outcome = await connector.executeReadQuery("DELETE FROM users");

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("read_only_violation");
    }
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("surfaces a structured error (not an unhandled exception) when the query itself fails", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute.mockRejectedValue(new Error("ORA-00942: table or view does not exist"));
    const connector = new OracleConnector();
    await connector.connect(validConfig);

    const outcome = await connector.executeReadQuery("SELECT * FROM missing");

    expect(isConnectorError(outcome)).toBe(true);
  });
});
