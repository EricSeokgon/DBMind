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
  ExecuteWriteOutcome,
  IntrospectSchemaOutcome,
  WriteProposal
} from "@dbmind/core";
import {
  assertReadOnlyQuery,
  createConnectorError,
  isProposalExpired,
  ReadOnlyViolationError,
  verifyApprovalToken
} from "@dbmind/core";
import { mapOracleError } from "./errorMapping.js";
import { buildOracleSchemaIR } from "./schemaMapping.js";
import type { OracleColumnRow, OracleForeignKeyRow, OracleIndexRow, OraclePrimaryKeyRow } from "./schemaMapping.js";

/** A connection object shaped like `oracledb.Connection`, kept minimal and
 * engine-local — this type never crosses the public {@link Connector} surface. */
interface OracleDbConnection {
  close(): Promise<void>;
  execute(
    sql: string,
    ...rest: unknown[]
  ): Promise<{ rows?: unknown[]; metaData?: { name: string }[]; rowsAffected?: number }>;
}

const DEFAULT_CONNECT_TIMEOUT_MS = 5000;

/**
 * Build an Oracle Easy Connect string, appending a `connect_timeout` (in
 * whole seconds) so `connect()` honors REQ-003's bounded-timeout requirement
 * — parity with {@link PostgresConnector}'s `connectionTimeoutMillis` (M6).
 */
function buildConnectString(config: ConnectionConfig): string {
  const timeoutSeconds = Math.ceil((config.connectTimeoutMs ?? DEFAULT_CONNECT_TIMEOUT_MS) / 1000);
  return `${config.host}:${config.port}/${config.database}?connect_timeout=${timeoutSeconds}`;
}

// Oracle returns unquoted column aliases in UPPERCASE by default; these
// queries rely on that default rather than quoting aliases, so the raw rows
// are transformed (uppercase keys -> lowercase OracleColumnRow etc. shape)
// before being handed to buildOracleSchemaIR.

const COLUMNS_QUERY = `
  SELECT owner, table_name, column_name, data_type, data_scale, nullable, data_default
  FROM all_tab_columns
  WHERE owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')
  ORDER BY table_name, column_id
`;

const PRIMARY_KEYS_QUERY = `
  SELECT acc.owner, acc.table_name, ac.constraint_name, acc.column_name, acc.position
  FROM all_constraints ac
  JOIN all_cons_columns acc
    ON ac.constraint_name = acc.constraint_name AND ac.owner = acc.owner
  WHERE ac.constraint_type = 'P'
    AND ac.owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')
`;

const FOREIGN_KEYS_QUERY = `
  SELECT acc.owner, acc.table_name, ac.constraint_name, acc.column_name,
         r_acc.table_name AS referenced_table, r_acc.column_name AS referenced_column
  FROM all_constraints ac
  JOIN all_cons_columns acc
    ON ac.constraint_name = acc.constraint_name AND ac.owner = acc.owner
  JOIN all_cons_columns r_acc
    ON ac.r_constraint_name = r_acc.constraint_name AND ac.owner = r_acc.owner
  WHERE ac.constraint_type = 'R'
    AND ac.owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')
`;

const INDEXES_QUERY = `
  SELECT ic.table_owner AS owner, ic.table_name, ic.index_name, ic.column_name,
         DECODE(i.uniqueness, 'UNIQUE', 1, 0) AS is_unique
  FROM all_ind_columns ic
  JOIN all_indexes i
    ON ic.index_name = i.index_name AND ic.table_owner = i.owner
  WHERE ic.table_owner = SYS_CONTEXT('USERENV', 'CURRENT_SCHEMA')
  ORDER BY ic.table_name, ic.index_name, ic.column_position
`;

function toColumnRow(raw: Record<string, unknown>): OracleColumnRow {
  return {
    owner: String(raw.OWNER),
    table_name: String(raw.TABLE_NAME),
    column_name: String(raw.COLUMN_NAME),
    data_type: String(raw.DATA_TYPE),
    data_scale: (raw.DATA_SCALE as number | null | undefined) ?? null,
    nullable: (raw.NULLABLE as "Y" | "N") ?? "Y",
    data_default: (raw.DATA_DEFAULT as string | null | undefined) ?? null
  };
}

function toPrimaryKeyRow(raw: Record<string, unknown>): OraclePrimaryKeyRow {
  return {
    owner: String(raw.OWNER),
    table_name: String(raw.TABLE_NAME),
    constraint_name: String(raw.CONSTRAINT_NAME),
    column_name: String(raw.COLUMN_NAME),
    position: Number(raw.POSITION)
  };
}

function toForeignKeyRow(raw: Record<string, unknown>): OracleForeignKeyRow {
  return {
    owner: String(raw.OWNER),
    table_name: String(raw.TABLE_NAME),
    constraint_name: String(raw.CONSTRAINT_NAME),
    column_name: String(raw.COLUMN_NAME),
    referenced_table: String(raw.REFERENCED_TABLE),
    referenced_column: String(raw.REFERENCED_COLUMN)
  };
}

function toIndexRow(raw: Record<string, unknown>): OracleIndexRow {
  return {
    owner: String(raw.OWNER),
    table_name: String(raw.TABLE_NAME),
    index_name: String(raw.INDEX_NAME),
    column_name: String(raw.COLUMN_NAME),
    is_unique: Boolean(raw.IS_UNIQUE)
  };
}

export class OracleConnector implements Connector {
  private connection: OracleDbConnection | null = null;

  // @MX:DEBT: [AUTO] single-use 추적이 이 Connector 인스턴스의 프로세스-로컬 메모리(Set<string>)에만 의존
  // @MX:CEILING: 단일 프로세스·단일 Connector 인스턴스 생존 기간 내에서만 안전
  // @MX:UPGRADE: 멀티 프로세스 동시 승인 지원이 실제 요구사항이 될 때(예: GUI+MCP 동시 운용) 공유 저장소(파일 락, 로컬 DB 등) 기반으로 교체
  // @MX:SPEC: SPEC-DB-005 design.md §4.2
  private readonly consumedProposalIds = new Set<string>();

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

  async introspectSchema(): Promise<IntrospectSchemaOutcome> {
    if (!this.connection) {
      return createConnectorError("not_connected", "introspectSchema() called before connect()");
    }
    try {
      const columnsRes = await this.connection.execute(COLUMNS_QUERY);
      const pkRes = await this.connection.execute(PRIMARY_KEYS_QUERY);
      const fkRes = await this.connection.execute(FOREIGN_KEYS_QUERY);
      const idxRes = await this.connection.execute(INDEXES_QUERY);
      return buildOracleSchemaIR(
        (columnsRes.rows ?? []).map((r) => toColumnRow(r as Record<string, unknown>)),
        (pkRes.rows ?? []).map((r) => toPrimaryKeyRow(r as Record<string, unknown>)),
        (fkRes.rows ?? []).map((r) => toForeignKeyRow(r as Record<string, unknown>)),
        (idxRes.rows ?? []).map((r) => toIndexRow(r as Record<string, unknown>))
      );
    } catch (err) {
      return mapOracleError(err);
    }
  }

  async executeReadQuery(sql: string): Promise<ExecuteReadQueryOutcome> {
    if (!this.connection) {
      return createConnectorError("not_connected", "executeReadQuery() called before connect()");
    }
    try {
      assertReadOnlyQuery(sql);
    } catch (err) {
      if (err instanceof ReadOnlyViolationError) {
        return createConnectorError("read_only_violation", err.message);
      }
      throw err;
    }
    try {
      const result = await this.connection.execute(sql);
      const columns = (result.metaData ?? []).map((m) => m.name);
      const rows = (result.rows ?? []) as unknown[][];
      return { columns, rows };
    } catch (err) {
      return mapOracleError(err);
    }
  }

  /**
   * SPEC-DB-005 (REQ-002, REQ-005, REQ-006, REQ-009, REQ-010/019, REQ-011,
   * REQ-012, plan.md §2.5/design.md §5) — the confirm half of the two-phase
   * write gate.
   *
   * @MX:NOTE: [AUTO] node-oracledb의 autoCommit 기본값은 false다 — executeReadQuery는
   * 조회이므로 이 문제가 드러나지 않았지만(research.md §4), 쓰기 경로는 명시적으로
   * { autoCommit: true }를 전달하지 않으면 실행은 성공해도 커밋되지 않아 연결 종료 시
   * 조용히 롤백될 위험이 있다. PostgresConnector의 pool.query는 기본적으로 자동
   * 커밋되므로 이 비대칭은 Oracle adapter에만 해당한다.
   */
  async executeApprovedWrite(proposal: WriteProposal, approvalToken: string): Promise<ExecuteWriteOutcome> {
    if (!this.connection) {
      return createConnectorError("not_connected", "executeApprovedWrite() called before connect()");
    }
    if (!verifyApprovalToken(proposal, approvalToken)) {
      return createConnectorError(
        "approval_token_mismatch",
        "approval token does not match this proposal's bound content (id/sql/expiresAt)"
      );
    }
    if (isProposalExpired(proposal)) {
      return createConnectorError("proposal_expired", "write proposal has expired");
    }
    if (this.consumedProposalIds.has(proposal.id)) {
      return createConnectorError("proposal_already_consumed", "write proposal has already been executed");
    }
    try {
      const result = await this.connection.execute(proposal.sql, [], { autoCommit: true });
      this.consumedProposalIds.add(proposal.id);
      return { status: "executed", rowsAffected: result.rowsAffected ?? 0 };
    } catch (err) {
      return mapOracleError(err);
    }
  }
}
