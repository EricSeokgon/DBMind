/**
 * Common Connector interface (REQ-001) — every engine adapter (PostgreSQL,
 * Oracle, ...) implements exactly these four methods, with engine-neutral
 * input/output types. No engine-specific type (e.g. a raw `pg.Client` or
 * `oracledb.Connection`) may appear in these public signatures.
 */
// @MX:ANCHOR: [AUTO] 모든 엔진 adapter(PostgreSQL, Oracle, 향후 추가 엔진)가 구현하는 공통 계약
// @MX:REASON: fan_in >= 3 예상 — PostgresConnector, OracleConnector, 그리고 SPEC-API-002(MCP 서버)가
// 이 인터페이스를 직접 소비한다. 시그니처 변경은 모든 adapter와 다운스트림 SPEC의 재작업을 유발한다.
// @MX:SPEC: SPEC-DB-001 REQ-001
import type { ConnectorError } from "../errors/ConnectorError.js";
import type { SchemaIR } from "../schema/ir.js";

export interface ConnectionConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  /** Bounded connect timeout (REQ-003/REQ-004). Adapter-defined default when omitted. */
  connectTimeoutMs?: number;
}

export interface ConnectionSuccess {
  status: "connected";
}

export type ConnectOutcome = ConnectionSuccess | ConnectorError;

export interface QueryResult {
  columns: string[];
  rows: unknown[][];
}

export type ExecuteReadQueryOutcome = QueryResult | ConnectorError;
export type IntrospectSchemaOutcome = SchemaIR | ConnectorError;

export interface Connector {
  connect(config: ConnectionConfig): Promise<ConnectOutcome>;
  disconnect(): Promise<void>;
  introspectSchema(): Promise<IntrospectSchemaOutcome>;
  executeReadQuery(sql: string): Promise<ExecuteReadQueryOutcome>;
}

/** Type guard narrowing a {@link ConnectOutcome} to the success branch. */
export function isConnectionSuccess(value: ConnectOutcome): value is ConnectionSuccess {
  return value.status === "connected";
}
