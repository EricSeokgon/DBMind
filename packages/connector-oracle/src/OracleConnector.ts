/**
 * Oracle adapter implementing the common {@link Connector} interface
 * (REQ-001, REQ-003) via `node-oracledb` (npm package name: `oracledb`).
 *
 * Thin mode: `oracledb` runs in pure-JavaScript Thin mode by default — no
 * Oracle Instant Client install required — as long as `oracledb.initOracleClient()`
 * is never called. This adapter never calls it, so it stays in Thin mode
 * (plan.md §4, "node-oracledb, Thin mode 우선").
 */
import oracledb from "oracledb";
import type {
  Connector,
  ConnectionConfig,
  ConnectOutcome,
  ExecuteReadQueryOutcome,
  IntrospectSchemaOutcome
} from "@dbmind/core";
import { createConnectorError } from "@dbmind/core";
import { mapOracleError } from "./errorMapping.js";

/** A connection object shaped like `oracledb.Connection`, kept minimal and
 * engine-local — this type never crosses the public {@link Connector} surface. */
interface OracleDbConnection {
  close(): Promise<void>;
  execute(sql: string, ...rest: unknown[]): Promise<unknown>;
}

function buildConnectString(config: ConnectionConfig): string {
  return `${config.host}:${config.port}/${config.database}`;
}

export class OracleConnector implements Connector {
  private connection: OracleDbConnection | null = null;

  async connect(config: ConnectionConfig): Promise<ConnectOutcome> {
    try {
      const connection = (await oracledb.getConnection({
        user: config.user,
        password: config.password,
        connectString: buildConnectString(config)
      })) as unknown as OracleDbConnection;
      this.connection = connection;
      return { status: "connected" };
    } catch (err) {
      return mapOracleError(err);
    }
  }

  async disconnect(): Promise<void> {
    if (this.connection) {
      await this.connection.close();
      this.connection = null;
    }
  }

  // @MX:TODO: [AUTO] M4에서 introspectSchema 구현 (ALL_TABLES/ALL_TAB_COLUMNS 등 조회 → 공통 IR 매핑)
  async introspectSchema(): Promise<IntrospectSchemaOutcome> {
    if (!this.connection) {
      return createConnectorError("not_connected", "introspectSchema() called before connect()");
    }
    return createConnectorError("unknown", "introspectSchema() not yet implemented (M4)");
  }

  // @MX:TODO: [AUTO] M5에서 executeReadQuery 구현 (read-only 경계 검증 + 쿼리 실행)
  async executeReadQuery(_sql: string): Promise<ExecuteReadQueryOutcome> {
    if (!this.connection) {
      return createConnectorError("not_connected", "executeReadQuery() called before connect()");
    }
    return createConnectorError("unknown", "executeReadQuery() not yet implemented (M5)");
  }
}
