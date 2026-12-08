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
import { assertReadOnlyQuery, createConnectorError, ReadOnlyViolationError } from "@dbmind/core";
import { mapOracleError } from "./errorMapping.js";
import { buildOracleSchemaIR } from "./schemaMapping.js";
import type { OracleColumnRow, OracleForeignKeyRow, OracleIndexRow, OraclePrimaryKeyRow } from "./schemaMapping.js";

/** A connection object shaped like `oracledb.Connection`, kept minimal and
 * engine-local — this type never crosses the public {@link Connector} surface. */
interface OracleDbConnection {
  close(): Promise<void>;
  execute(sql: string, ...rest: unknown[]): Promise<{ rows?: unknown[]; metaData?: { name: string }[] }>;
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
}
