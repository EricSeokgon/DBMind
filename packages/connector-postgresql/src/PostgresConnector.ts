/**
 * PostgreSQL adapter implementing the common {@link Connector} interface
 * (REQ-001, REQ-004) via `pg` (node-postgres).
 */
import { Pool } from "pg";
import type {
  Connector,
  ConnectionConfig,
  ConnectOutcome,
  ExecuteReadQueryOutcome,
  IntrospectSchemaOutcome
} from "@dbmind/core";
import { createConnectorError } from "@dbmind/core";
import { mapPgError } from "./errorMapping.js";

const DEFAULT_CONNECT_TIMEOUT_MS = 5000;

export class PostgresConnector implements Connector {
  private pool: Pool | null = null;

  async connect(config: ConnectionConfig): Promise<ConnectOutcome> {
    const pool = new Pool({
      host: config.host,
      port: config.port,
      user: config.user,
      password: config.password,
      database: config.database,
      connectionTimeoutMillis: config.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS
    });

    try {
      const client = await pool.connect();
      client.release();
      this.pool = pool;
      return { status: "connected" };
    } catch (err) {
      try {
        await pool.end();
      } catch {
        // pool was never fully established — nothing to close
      }
      return mapPgError(err);
    }
  }

  async disconnect(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }

  // @MX:TODO: [AUTO] M4에서 introspectSchema 구현 (information_schema 쿼리 → 공통 IR 매핑)
  async introspectSchema(): Promise<IntrospectSchemaOutcome> {
    if (!this.pool) {
      return createConnectorError("not_connected", "introspectSchema() called before connect()");
    }
    return createConnectorError("unknown", "introspectSchema() not yet implemented (M4)");
  }

  // @MX:TODO: [AUTO] M5에서 executeReadQuery 구현 (read-only 경계 검증 + 쿼리 실행)
  async executeReadQuery(_sql: string): Promise<ExecuteReadQueryOutcome> {
    if (!this.pool) {
      return createConnectorError("not_connected", "executeReadQuery() called before connect()");
    }
    return createConnectorError("unknown", "executeReadQuery() not yet implemented (M5)");
  }
}
