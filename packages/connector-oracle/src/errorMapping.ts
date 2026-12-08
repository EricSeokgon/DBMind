import { createConnectorError } from "@dbmind/core";
import type { ConnectorError } from "@dbmind/core";

/**
 * Map a raw `oracledb` driver error to the engine-neutral {@link ConnectorError}
 * shape (REQ-007). `oracledb` errors carry an ORA-NNNNN code embedded in the
 * message rather than a structured `.code` field, so classification is
 * message-pattern based.
 */
export function mapOracleError(err: unknown): ConnectorError {
  const message = err instanceof Error ? err.message : String(err);

  // ORA-01017: invalid username/password; ORA-01005: null password given
  if (/ORA-0101[57]/.test(message)) {
    return createConnectorError("auth_failed", message);
  }

  // ORA-12541: TNS:no listener; ORA-12154: TNS:could not resolve the connect identifier
  if (/ORA-1254[14]/.test(message)) {
    return createConnectorError("unreachable", message);
  }

  // ORA-12170: TNS:Connect timeout occurred; ORA-12535: TNS:operation timed out
  if (/ORA-12170|ORA-12535/.test(message) || /timeout/i.test(message)) {
    return createConnectorError("timeout", message);
  }

  return createConnectorError("unknown", message);
}
