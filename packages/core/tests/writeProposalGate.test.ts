import { describe, expect, it, vi, afterEach } from "vitest";
import {
  proposeWrite,
  verifyApprovalToken,
  isProposalExpired,
  DEFAULT_TTL_MS,
  MAX_TTL_MS
} from "../src/safety/writeProposalGate.js";
import { isConnectorError } from "../src/errors/ConnectorError.js";
import type { WriteProposal } from "../src/connector/Connector.js";

const DML = "UPDATE customers SET status = 'active' WHERE id = 1";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("proposeWrite (REQ-001, REQ-007/REQ-018 — classification gate + proposal creation)", () => {
  it("returns a WriteProposal with id/sql/approvalToken/expiresAt for a valid DML statement (AC-001)", () => {
    const outcome = proposeWrite(DML);
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.sql).toBe(DML);
      expect(typeof outcome.id).toBe("string");
      expect(outcome.id.length).toBeGreaterThan(0);
      expect(typeof outcome.approvalToken).toBe("string");
      expect(outcome.approvalToken.length).toBeGreaterThan(0);
      expect(outcome.expiresAt).toBeGreaterThan(Date.now());
    }
  });

  it("returns a not_a_write_statement error for a SELECT statement, and produces no proposal (AC-007, REQ-007, REQ-018)", () => {
    const outcome = proposeWrite("SELECT * FROM customers");
    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_a_write_statement");
    }
  });

  it("returns a not_a_write_statement error for a stacked multi-statement string (AC-008, REQ-016)", () => {
    const outcome = proposeWrite("DELETE FROM logs; DROP TABLE logs");
    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_a_write_statement");
    }
  });

  it("returns a not_a_write_statement error for an empty/blank string", () => {
    const outcome = proposeWrite("   ");
    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_a_write_statement");
    }
  });

  it("assigns the system-default bounded TTL when no options are given (AC-011, REQ-008)", () => {
    const before = Date.now();
    const outcome = proposeWrite(DML);
    const after = Date.now();
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.expiresAt).toBeGreaterThanOrEqual(before + DEFAULT_TTL_MS);
      expect(outcome.expiresAt).toBeLessThanOrEqual(after + DEFAULT_TTL_MS);
    }
  });

  it("clamps an explicit ttlMs exceeding the system maximum down to MAX_TTL_MS (AC-012, REQ-020)", () => {
    const before = Date.now();
    const outcome = proposeWrite(DML, { ttlMs: MAX_TTL_MS + 1000 });
    const after = Date.now();
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.expiresAt).toBeGreaterThanOrEqual(before + MAX_TTL_MS);
      expect(outcome.expiresAt).toBeLessThanOrEqual(after + MAX_TTL_MS);
    }
  });

  it("honors an explicit ttlMs that is within the system maximum, unclamped (AC-012 contrast case)", () => {
    const before = Date.now();
    const customTtl = MAX_TTL_MS - 1000;
    const outcome = proposeWrite(DML, { ttlMs: customTtl });
    const after = Date.now();
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.expiresAt).toBeGreaterThanOrEqual(before + customTtl);
      expect(outcome.expiresAt).toBeLessThanOrEqual(after + customTtl);
    }
  });

  it("generates a unique id and token across repeated calls for the identical SQL text", () => {
    const a = proposeWrite("DELETE FROM logs WHERE id = 1");
    const b = proposeWrite("DELETE FROM logs WHERE id = 1");
    expect(isConnectorError(a)).toBe(false);
    expect(isConnectorError(b)).toBe(false);
    if (!isConnectorError(a) && !isConnectorError(b)) {
      expect(a.id).not.toBe(b.id);
      expect(a.approvalToken).not.toBe(b.approvalToken);
    }
  });
});

describe("verifyApprovalToken (REQ-002/003/004, REQ-010/REQ-019 — HMAC content-bound token, TOCTOU defense)", () => {
  it("returns true for the token proposeWrite returned, against its own unmodified proposal", () => {
    const outcome = proposeWrite(DML);
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(verifyApprovalToken(outcome, outcome.approvalToken)).toBe(true);
    }
  });

  it("returns false for an unrelated/incorrect (but same-length hex) token string (AC-003)", () => {
    const outcome = proposeWrite(DML);
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(verifyApprovalToken(outcome, "deadbeef".repeat(8))).toBe(false);
    }
  });

  it("returns false for a malformed/non-hex token string", () => {
    const outcome = proposeWrite(DML);
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(verifyApprovalToken(outcome, "not-a-hex-token")).toBe(false);
    }
  });

  it("returns false once the proposal's sql field is tampered after creation, even with the original token (AC-004 — TOCTOU defense)", () => {
    const outcome = proposeWrite(DML);
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      const tampered: WriteProposal = { ...outcome, sql: "DROP TABLE customers" };
      expect(verifyApprovalToken(tampered, outcome.approvalToken)).toBe(false);
    }
  });

  it("returns false once the proposal's id field is tampered after creation", () => {
    const outcome = proposeWrite("DELETE FROM logs WHERE id = 1");
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      const tampered: WriteProposal = { ...outcome, id: `${outcome.id}-x` };
      expect(verifyApprovalToken(tampered, outcome.approvalToken)).toBe(false);
    }
  });

  it("returns false once the proposal's expiresAt field is tampered after creation", () => {
    const outcome = proposeWrite("DELETE FROM logs WHERE id = 1");
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      const tampered: WriteProposal = { ...outcome, expiresAt: outcome.expiresAt + 100000 };
      expect(verifyApprovalToken(tampered, outcome.approvalToken)).toBe(false);
    }
  });

  it("returns false for a completely forged proposal never produced by proposeWrite (no knowledge of secretKey)", () => {
    const forged: WriteProposal = {
      id: "forged-id",
      sql: "DELETE FROM users",
      approvalToken: "a".repeat(64),
      expiresAt: Date.now() + 100000
    };
    expect(verifyApprovalToken(forged, forged.approvalToken)).toBe(false);
  });
});

describe("isProposalExpired (REQ-009)", () => {
  it("returns false for a freshly created, unexpired proposal", () => {
    const outcome = proposeWrite("DELETE FROM logs WHERE id = 1");
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(isProposalExpired(outcome)).toBe(false);
    }
  });

  it("returns true once the current time has passed expiresAt (AC-005)", () => {
    const outcome = proposeWrite("DELETE FROM logs WHERE id = 1", { ttlMs: 1 });
    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      vi.spyOn(Date, "now").mockReturnValue(outcome.expiresAt + 1);
      expect(isProposalExpired(outcome)).toBe(true);
    }
  });
});
