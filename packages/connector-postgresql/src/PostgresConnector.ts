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
import { assertReadOnlyQuery, createConnectorError, ReadOnlyViolationError } from "@dbmind/core";
import { mapPgError } from "./errorMapping.js";
import { buildPostgresSchemaIR } from "./schemaMapping.js";
import type { PgColumnRow, PgForeignKeyRow, PgIndexRow, PgPrimaryKeyRow } from "./schemaMapping.js";

const DEFAULT_CONNECT_TIMEOUT_MS = 5000;

const EXCLUDED_SCHEMAS = "('pg_catalog', 'information_schema')";

const COLUMNS_QUERY = `
  SELECT table_schema, table_name, column_name, udt_name, is_nullable, column_default
  FROM information_schema.columns
  WHERE table_schema NOT IN ${EXCLUDED_SCHEMAS}
  ORDER BY table_schema, table_name, ordinal_position
`;

const PRIMARY_KEYS_QUERY = `
  SELECT tc.table_schema, tc.table_name, tc.constraint_name, kcu.column_name, kcu.ordinal_position
  FROM information_schema.table_constraints tc
  JOIN information_schema.key_column_usage kcu
    ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
  WHERE tc.constraint_type = 'PRIMARY KEY'
    AND tc.table_schema NOT IN ${EXCLUDED_SCHEMAS}
`;

const FOREIGN_KEYS_QUERY = `
  SELECT tc.table_schema, tc.table_name, tc.constraint_name, kcu.column_name,
         ccu.table_name AS referenced_table, ccu.column_name AS referenced_column
  FROM information_schema.table_constraints tc
  JOIN information_schema.key_column_usage kcu
    ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
  JOIN information_schema.constraint_column_usage ccu
    ON tc.constraint_name = ccu.constraint_name AND tc.table_schema = ccu.table_schema
  WHERE tc.constraint_type = 'FOREIGN KEY'
    AND tc.table_schema NOT IN ${EXCLUDED_SCHEMAS}
`;

const INDEXES_QUERY = `
  SELECT
    n.nspname AS table_schema,
    t.relname AS table_name,
    i.relname AS index_name,
    a.attname AS column_name,
    ix.indisunique AS is_unique
  FROM pg_index ix
  JOIN pg_class t ON t.oid = ix.indrelid
  JOIN pg_class i ON i.oid = ix.indexrelid
  JOIN pg_namespace n ON n.oid = t.relnamespace
  JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = ANY(ix.indkey)
  WHERE n.nspname NOT IN ${EXCLUDED_SCHEMAS}
  ORDER BY table_schema, table_name, index_name
`;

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

  async introspectSchema(): Promise<IntrospectSchemaOutcome> {
    if (!this.pool) {
      return createConnectorError("not_connected", "introspectSchema() called before connect()");
    }
    try {
      const columnsRes = await this.pool.query(COLUMNS_QUERY);
      const pkRes = await this.pool.query(PRIMARY_KEYS_QUERY);
      const fkRes = await this.pool.query(FOREIGN_KEYS_QUERY);
      const idxRes = await this.pool.query(INDEXES_QUERY);
      return buildPostgresSchemaIR(
        columnsRes.rows as PgColumnRow[],
        pkRes.rows as PgPrimaryKeyRow[],
        fkRes.rows as PgForeignKeyRow[],
        idxRes.rows as PgIndexRow[]
      );
    } catch (err) {
      return mapPgError(err);
    }
  }

  async executeReadQuery(sql: string): Promise<ExecuteReadQueryOutcome> {
    if (!this.pool) {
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
      const result = await this.pool.query(sql);
      const columns = result.fields.map((f) => f.name);
      const rows = result.rows.map((row: Record<string, unknown>) => columns.map((c) => row[c]));
      return { columns, rows };
    } catch (err) {
      return mapPgError(err);
    }
  }
}
