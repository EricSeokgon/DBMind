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
  | "unknown"
  // SPEC-DB-005 — write-approval-gate error reasons (REQ-007/018, REQ-009,
  // REQ-011, REQ-010/019). Added as a structural-typing-compatible extension
  // of this discriminated union; isConnectorError() needs no change.
  | "not_a_write_statement"
  | "proposal_expired"
  | "proposal_already_consumed"
  | "approval_token_mismatch";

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
