import { createConnectorError } from "@dbmind/core";
import type { ConnectorError } from "@dbmind/core";

/**
 * Map a raw `pg` driver error (connection or query failure) to the
 * engine-neutral {@link ConnectorError} shape (REQ-007). Classification is
 * best-effort: PostgreSQL error codes take priority, falling back to
 * message-pattern matching for Node-level network errors (which carry a
 * `code` like ECONNREFUSED / ENOTFOUND / ETIMEDOUT rather than a PG SQLSTATE).
 */
export function mapPgError(err: unknown): ConnectorError {
  const code = (err as NodeJS.ErrnoException | undefined)?.code;
  const message = err instanceof Error ? err.message : String(err);

  // PostgreSQL SQLSTATE 28P01 = invalid_password; 28000 = invalid_authorization_specification
  if (code === "28P01" || code === "28000" || /password authentication failed/i.test(message)) {
    return createConnectorError("auth_failed", message);
  }

  if (code === "ECONNREFUSED" || code === "ENOTFOUND" || code === "EHOSTUNREACH") {
    return createConnectorError("unreachable", message);
  }

  if (code === "ETIMEDOUT" || /timeout/i.test(message)) {
    return createConnectorError("timeout", message);
  }

  return createConnectorError("unknown", message);
}
