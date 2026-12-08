import type { Connector, ConnectorError, CredentialStore, EngineName } from "@dbmind/core";
import { createConnectorError, EnvCredentialStore, isConnectorError } from "@dbmind/core";
import { OracleConnector } from "@dbmind/connector-oracle";
import { PostgresConnector } from "@dbmind/connector-postgresql";
import type { ConnectionEntry, ConnectionRegistry, ResolveConnectorResult } from "./ConnectionRegistry.js";

const KNOWN_ENGINES: readonly EngineName[] = ["postgresql", "oracle"];

function isKnownEngine(value: string): value is EngineName {
  return (KNOWN_ENGINES as readonly string[]).includes(value);
}

/**
 * Parses the `DBMIND_CONNECTIONS` env var — a comma-separated list of
 * `connectionId:engine` pairs (plan.md §2.2). Unparseable or
 * unrecognized-engine entries are skipped rather than throwing, so one
 * malformed entry never takes down the whole directory.
 */
export function parseConnectionsEnv(raw: string | undefined): ConnectionEntry[] {
  if (!raw || raw.trim().length === 0) {
    return [];
  }
  const entries: ConnectionEntry[] = [];
  for (const pair of raw.split(",")) {
    const [connectionId, engine] = pair.split(":").map((part) => part.trim());
    if (!connectionId || !engine || !isKnownEngine(engine)) {
      continue;
    }
    entries.push({ connectionId, engine });
  }
  return entries;
}

/** Builds the concrete `@dbmind/core` adapter matching the given engine. */
export function defaultConnectorFactory(engine: EngineName): Connector {
  switch (engine) {
    case "postgresql":
      return new PostgresConnector();
    case "oracle":
      return new OracleConnector();
  }
}

/**
 * Environment-variable-backed {@link ConnectionRegistry} (plan.md §2.2
 * MVP default). `connectionId` doubles as the {@link EnvCredentialStore}
 * key prefix, upper-cased per that store's convention.
 */
export class EnvConnectionRegistry implements ConnectionRegistry {
  private readonly credentialStore: CredentialStore;
  private readonly connectorFactory: (engine: EngineName) => Connector;

  constructor(
    credentialStore: CredentialStore = new EnvCredentialStore(),
    connectorFactory: (engine: EngineName) => Connector = defaultConnectorFactory
  ) {
    this.credentialStore = credentialStore;
    this.connectorFactory = connectorFactory;
  }

  async listConnections(): Promise<ConnectionEntry[]> {
    return parseConnectionsEnv(process.env.DBMIND_CONNECTIONS);
  }

  async resolveConnector(connectionId: string): Promise<ResolveConnectorResult> {
    const entries = await this.listConnections();
    const entry = entries.find((candidate) => candidate.connectionId === connectionId);
    if (!entry) {
      return { status: "not_found" };
    }

    let error: ConnectorError;
    try {
      const config = await this.credentialStore.getCredentials(connectionId.toUpperCase());
      const connector = this.connectorFactory(entry.engine);
      const outcome = await connector.connect(config);
      if (isConnectorError(outcome)) {
        error = outcome;
      } else {
        return { status: "ok", connector };
      }
    } catch (err) {
      error = createConnectorError("auth_failed", err instanceof Error ? err.message : String(err));
    }
    return { status: "error", error };
  }
}
