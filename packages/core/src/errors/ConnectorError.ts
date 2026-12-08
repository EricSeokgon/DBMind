/**
 * Engine-neutral structured connection/query error (REQ-007).
 *
 * `executeReadQuery`, `connect`, and `introspectSchema` all return this shape
 * on failure instead of throwing an unhandled exception, per REQ-007 (WHILE
 * credentials are invalid or the host is unreachable, THE SYSTEM SHALL report
 * a structured connection-error state rather than an unhandled exception).
 */
export type ConnectorErrorReason =
  | "auth_failed"
  | "unreachable"
  | "timeout"
  | "read_only_violation"
  | "not_connected"
  | "unknown";

export interface ConnectorError {
  status: "error";
  reason: ConnectorErrorReason;
  message: string;
}

/** Build a structured {@link ConnectorError}. */
export function createConnectorError(
  reason: ConnectorErrorReason,
  message: string
): ConnectorError {
  return { status: "error", reason, message };
}

/** Type guard distinguishing a {@link ConnectorError} from a success value. */
export function isConnectorError(value: unknown): value is ConnectorError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    candidate.status === "error" &&
    typeof candidate.reason === "string" &&
    typeof candidate.message === "string"
  );
}
