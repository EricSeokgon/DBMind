import { afterEach, describe, expect, it, vi } from "vitest";
import type { ConnectionConfig, ConnectOutcome, Connector } from "@dbmind/core";
import { createConnectorError } from "@dbmind/core";
import { OracleConnector } from "@dbmind/connector-oracle";
import { PostgresConnector } from "@dbmind/connector-postgresql";
import {
  EnvConnectionRegistry,
  defaultConnectorFactory,
  parseConnectionsEnv
} from "../../src/registry/EnvConnectionRegistry.js";

const validConfig: ConnectionConfig = {
  host: "localhost",
  port: 5432,
  user: "testuser",
  password: "testpass",
  database: "testdb"
};

function makeFakeConnector(outcome: ConnectOutcome): Connector {
  return {
    connect: vi.fn().mockResolvedValue(outcome),
    disconnect: vi.fn().mockResolvedValue(undefined),
    introspectSchema: vi.fn(),
    executeReadQuery: vi.fn()
  };
}

describe("parseConnectionsEnv (M2, REQ-004, REQ-005)", () => {
  it("returns an empty array when the env var is undefined (AC-004)", () => {
    expect(parseConnectionsEnv(undefined)).toEqual([]);
  });

  it("returns an empty array when the env var is an empty string", () => {
    expect(parseConnectionsEnv("")).toEqual([]);
  });

  it("parses a single 'id:engine' pair", () => {
    expect(parseConnectionsEnv("mydb:postgresql")).toEqual([
      { connectionId: "mydb", engine: "postgresql" }
    ]);
  });

  it("parses multiple comma-separated pairs", () => {
    expect(parseConnectionsEnv("mydb:postgresql,legacy:oracle")).toEqual([
      { connectionId: "mydb", engine: "postgresql" },
      { connectionId: "legacy", engine: "oracle" }
    ]);
  });

  it("skips entries with an unrecognized engine rather than throwing", () => {
    expect(parseConnectionsEnv("mydb:mysql,ok:oracle")).toEqual([
      { connectionId: "ok", engine: "oracle" }
    ]);
  });
});

describe("defaultConnectorFactory (M3/M4)", () => {
  it("builds a PostgresConnector for the 'postgresql' engine", () => {
    expect(defaultConnectorFactory("postgresql")).toBeInstanceOf(PostgresConnector);
  });

  it("builds an OracleConnector for the 'oracle' engine", () => {
    expect(defaultConnectorFactory("oracle")).toBeInstanceOf(OracleConnector);
  });
});

describe("EnvConnectionRegistry.listConnections (M2)", () => {
  const ORIGINAL_ENV = process.env.DBMIND_CONNECTIONS;

  afterEach(() => {
    if (ORIGINAL_ENV === undefined) {
      delete process.env.DBMIND_CONNECTIONS;
    } else {
      process.env.DBMIND_CONNECTIONS = ORIGINAL_ENV;
    }
  });

  it("reflects DBMIND_CONNECTIONS (AC-003)", async () => {
    process.env.DBMIND_CONNECTIONS = "mydb:postgresql";
    const registry = new EnvConnectionRegistry();

    await expect(registry.listConnections()).resolves.toEqual([
      { connectionId: "mydb", engine: "postgresql" }
    ]);
  });

  it("returns an empty array when unset (AC-004)", async () => {
    delete process.env.DBMIND_CONNECTIONS;
    const registry = new EnvConnectionRegistry();

    await expect(registry.listConnections()).resolves.toEqual([]);
  });
});

describe("EnvConnectionRegistry.resolveConnector (M3/M4)", () => {
  it("returns not_found for an unregistered connectionId (AC-006)", async () => {
    const registry = new EnvConnectionRegistry({ getCredentials: vi.fn() }, vi.fn());
    vi.spyOn(registry, "listConnections").mockResolvedValue([]);

    const result = await registry.resolveConnector("missing");

    expect(result).toEqual({ status: "not_found" });
  });

  it("builds the engine-matched connector, resolves credentials, connects, and returns it on success", async () => {
    const fakeConnector = makeFakeConnector({ status: "connected" });
    const credentialStore = { getCredentials: vi.fn().mockResolvedValue(validConfig) };
    const connectorFactory = vi.fn().mockReturnValue(fakeConnector);
    const registry = new EnvConnectionRegistry(credentialStore, connectorFactory);
    vi.spyOn(registry, "listConnections").mockResolvedValue([
      { connectionId: "mydb", engine: "postgresql" }
    ]);

    const result = await registry.resolveConnector("mydb");

    expect(connectorFactory).toHaveBeenCalledWith("postgresql");
    expect(credentialStore.getCredentials).toHaveBeenCalledWith("MYDB");
    expect(fakeConnector.connect).toHaveBeenCalledWith(validConfig);
    expect(result).toEqual({ status: "ok", connector: fakeConnector });
  });

  it("returns a structured error when the connector's connect() reports a ConnectorError", async () => {
    const connErr = createConnectorError("auth_failed", "bad password");
    const fakeConnector = makeFakeConnector(connErr);
    const credentialStore = { getCredentials: vi.fn().mockResolvedValue(validConfig) };
    const registry = new EnvConnectionRegistry(credentialStore, vi.fn().mockReturnValue(fakeConnector));
    vi.spyOn(registry, "listConnections").mockResolvedValue([
      { connectionId: "mydb", engine: "postgresql" }
    ]);

    const result = await registry.resolveConnector("mydb");

    expect(result).toEqual({ status: "error", error: connErr });
  });

  it("returns a structured error when credential resolution rejects", async () => {
    const credentialStore = {
      getCredentials: vi.fn().mockRejectedValue(new Error("missing env var"))
    };
    const registry = new EnvConnectionRegistry(credentialStore, vi.fn());
    vi.spyOn(registry, "listConnections").mockResolvedValue([
      { connectionId: "mydb", engine: "postgresql" }
    ]);

    const result = await registry.resolveConnector("mydb");

    expect(result.status).toBe("error");
    if (result.status === "error") {
      expect(result.error.message).toContain("missing env var");
    }
  });
});
