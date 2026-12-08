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
