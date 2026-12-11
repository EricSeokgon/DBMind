/**
 * Write-proposal gate (SPEC-DB-005 REQ-001, REQ-008, REQ-020) — the
 * engine-neutral, connection-free "propose" half of the two-phase
 * propose -> confirm write-approval API (design.md §2-§3).
 *
 * TOCTOU defense (design.md §3): the approval token is a keyed hash (HMAC)
 * computed over the proposal's CONTENT (`id|sql|expiresAt`), not merely an
 * opaque value keyed to the proposal's id. `secretKey` is a module-private
 * value generated once via `node:crypto`'s cryptographically secure
 * `randomBytes` and never leaves this module. If a caller mutates `sql`,
 * `id`, or `expiresAt` on a `WriteProposal` after `proposeWrite` returned
 * it, the HMAC recomputed from the mutated content no longer matches the
 * original token, and `verifyApprovalToken` returns false (REQ-010/REQ-019).
 *
 * Token comparison uses `node:crypto`'s `timingSafeEqual` (constant-time)
 * rather than `===`/`Buffer.equals()`, per spec.md §5's security
 * non-functional requirement (approval tokens must be unguessable and
 * compared without leaking timing side-channels).
 */
import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
import type { WriteProposal } from "../connector/Connector.js";
import { createConnectorError } from "../errors/ConnectorError.js";
import type { ConnectorError } from "../errors/ConnectorError.js";
import { isWriteStatement } from "./writeStatementGuard.js";

/** System-default bounded expiry (REQ-008) applied when `proposeWrite` is
 * called without an explicit `ttlMs` option. */
export const DEFAULT_TTL_MS = 5 * 60 * 1000; // 5 minutes

/** System-enforced maximum TTL (REQ-020) — an explicit `ttlMs` exceeding
 * this is clamped down to it rather than honored as-is. */
export const MAX_TTL_MS = 60 * 60 * 1000; // 1 hour

// @MX:ANCHOR: [AUTO] proposeWrite/executeApprovedWrite(verifyApprovalToken) 간의 승인 토큰 바인딩 계약
// @MX:REASON: fan_in >= 3 예상 — PostgresConnector.executeApprovedWrite, OracleConnector.executeApprovedWrite,
// 그리고 이 모듈의 proposeWrite 자체가 secretKey에 의존한다. secretKey가 바뀌면(모듈 재로드) 기존에 발급된
// 모든 승인 토큰이 즉시 무효화된다 — 이는 의도된 동작이다(프로세스 재시작 시 모든 미승인 제안은 폐기됨).
const secretKey = randomBytes(32);

let proposalCounter = 0;

/** Generates a unique, unguessable proposal id (CSPRNG-backed suffix). */
function generateProposalId(): string {
  proposalCounter += 1;
  return `wp-${Date.now()}-${proposalCounter}-${randomBytes(8).toString("hex")}`;
}

/** Computes the content-bound HMAC-SHA256 approval token (hex-encoded) for
 * `id|sql|expiresAt`. Recomputing this from a {@link WriteProposal}'s
 * current field values and comparing against the stored token is what
 * detects post-creation tampering (design.md §3.3). */
function computeApprovalToken(id: string, sql: string, expiresAt: number): string {
  return createHmac("sha256", secretKey).update(`${id}|${sql}|${expiresAt}`).digest("hex");
}

export interface ProposeWriteOptions {
  /** Explicit TTL in milliseconds; clamped to {@link MAX_TTL_MS} when it
   * exceeds the system maximum (REQ-020). Defaults to {@link DEFAULT_TTL_MS}
   * when omitted (REQ-008). */
  ttlMs?: number;
}

export type ProposeWriteOutcome = WriteProposal | ConnectorError;

/**
 * Classifies `sql` as a single DDL/DML write statement and, if valid,
 * returns an immutable {@link WriteProposal} carrying the exact statement
 * text, a unique id, a content-bound approval token, and a bounded expiry.
 * Returns a structured `not_a_write_statement` {@link ConnectorError} when
 * `sql` is not a single classifiable DDL/DML statement (REQ-007/REQ-018) —
 * a SELECT/WITH query, a stacked multi-statement string, or an empty/blank
 * string.
 *
 * Pure function: performs no I/O and is not bound to any `Connector`
 * instance (design.md §2.1 — `proposeWrite` is engine-neutral).
 */
export function proposeWrite(sql: string, options?: ProposeWriteOptions): ProposeWriteOutcome {
  if (!isWriteStatement(sql)) {
    return createConnectorError(
      "not_a_write_statement",
      "proposeWrite(): input is not a single classifiable DDL/DML statement " +
        "(a SELECT/WITH query, a stacked multi-statement string, or an empty/blank string)"
    );
  }

  const id = generateProposalId();
  const requestedTtlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
  const ttlMs = Math.min(requestedTtlMs, MAX_TTL_MS);
  const expiresAt = Date.now() + ttlMs;
  const approvalToken = computeApprovalToken(id, sql, expiresAt);

  return { id, sql, approvalToken, expiresAt };
}

/**
 * Recomputes the content-bound HMAC from `proposal`'s current `id`/`sql`/
 * `expiresAt` and compares it against `token` using a constant-time
 * comparison (`timingSafeEqual`). Returns false (never throws) for a
 * malformed/non-hex token, a length mismatch, a tampered proposal, or a
 * fully forged proposal never produced by {@link proposeWrite} (REQ-010,
 * REQ-019).
 */
export function verifyApprovalToken(proposal: WriteProposal, token: string): boolean {
  const expected = computeApprovalToken(proposal.id, proposal.sql, proposal.expiresAt);
  const expectedBuf = Buffer.from(expected, "hex");

  let tokenBuf: Buffer;
  try {
    tokenBuf = Buffer.from(token, "hex");
  } catch {
    return false;
  }

  // timingSafeEqual throws on a buffer-length mismatch; a length check
  // up front is itself a standard, non-sensitive early return (both sides
  // are fixed-length HMAC-SHA256 hex digests, so a length mismatch is
  // already a definitive "not equal" with no secret-dependent timing to
  // protect) before the constant-time comparison of equal-length buffers.
  if (tokenBuf.length !== expectedBuf.length) {
    return false;
  }

  return timingSafeEqual(expectedBuf, tokenBuf);
}

/** True once `proposal.expiresAt` has already passed (REQ-009). */
export function isProposalExpired(proposal: WriteProposal): boolean {
  return Date.now() > proposal.expiresAt;
}
