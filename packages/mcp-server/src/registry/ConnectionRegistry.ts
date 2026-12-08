import type { Connector, ConnectorError, EngineName } from "@dbmind/core";

/**
 * One configured DB connection, as exposed by `list_connections` (REQ-004).
 * Deliberately carries no credential fields — see REQ-007.
 */
export interface ConnectionEntry {
  connectionId: string;
  engine: EngineName;
}

/**
 * Outcome of resolving a `connectionId` into a connected {@link Connector}
 * (REQ-002, REQ-003). `not_found` covers an unregistered id (AC-006); `error`
 * covers a registered id whose connector failed to connect or whose
 * credentials could not be resolved — both surfaced as a structured
 * {@link ConnectorError}, never a thrown exception.
 */
export type ResolveConnectorResult =
  | { status: "ok"; connector: Connector }
  | { status: "not_found" }
  | { status: "error"; error: ConnectorError };

/**
 * Pluggable connection-directory abstraction consumed by all three MCP
 * tools. The only shipped implementation is {@link EnvConnectionRegistry}
 * (environment-variable driven, plan.md §2.2); the interface exists so the
 * tool handlers depend on no concrete storage mechanism.
 */
// @MX:ANCHOR: [AUTO] 3개 MCP 도구(list_connections, introspect_schema,
// execute_read_query) 모두가 이 인터페이스에 의존한다 — connectionId 식별자
// 설계의 변경 영향도가 가장 큰 지점(plan.md §2.2).
// @MX:REASON: fan_in >= 3 — 세 도구 핸들러가 동일 인터페이스를 소비하며,
// 시그니처 변경 시 전체 도구 표면이 재작업된다.
export interface ConnectionRegistry {
  listConnections(): Promise<ConnectionEntry[]>;
  resolveConnector(connectionId: string): Promise<ResolveConnectorResult>;
}
