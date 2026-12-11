import { describe, expect, it, vi, beforeEach } from "vitest";
import { isConnectorError, proposeWrite, verifyApprovalToken } from "@dbmind/core";
import type { ConnectionConfig, WriteProposal } from "@dbmind/core";

// Mock the `pg` module so these are unit tests against the adapter's logic,
// not an integration test requiring a live PostgreSQL server (none guaranteed
// in this environment) — same pattern as PostgresConnector.test.ts.
const mockConnect = vi.fn();
const mockEnd = vi.fn();
const mockRelease = vi.fn();
const mockQuery = vi.fn();
const mockPoolConstructor = vi.fn().mockImplementation(() => ({
  connect: mockConnect,
  end: mockEnd,
  query: mockQuery
}));

vi.mock("pg", () => {
  return {
    Pool: mockPoolConstructor
  };
});

const { PostgresConnector } = await import("../src/PostgresConnector.js");

const validConfig: ConnectionConfig = {
  host: "localhost",
  port: 5432,
  user: "testuser",
  password: "testpass",
  database: "testdb"
};

const DML = "UPDATE customers SET status = 'active' WHERE id = 1";

function freshValidProposal(): WriteProposal {
  const outcome = proposeWrite(DML);
  if (isConnectorError(outcome)) {
    throw new Error("test setup failure: proposeWrite unexpectedly returned an error");
  }
  return outcome;
}

describe("PostgresConnector.executeApprovedWrite (SPEC-DB-005 M5)", () => {
  beforeEach(() => {
    mockConnect.mockReset();
    mockPoolConstructor.mockClear();
    mockEnd.mockReset();
    mockRelease.mockReset();
    mockQuery.mockReset();
  });

  it("returns a structured not_connected error when called before connect() (AC-009, REQ-012)", async () => {
    const connector = new PostgresConnector();
    const proposal = freshValidProposal();

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_connected");
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("executes the proposal's captured SQL and reports rowsAffected on a valid propose/approve pair (AC-001)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal();

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.status).toBe("executed");
      expect(outcome.rowsAffected).toBe(1);
    }
    expect(mockQuery).toHaveBeenCalledWith(proposal.sql);
  });

  it("rejects with approval_token_mismatch for an unrelated token, and never executes (AC-003, REQ-010/019)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal();

    const outcome = await connector.executeApprovedWrite(proposal, "a".repeat(64));

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("approval_token_mismatch");
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("rejects a content-tampered proposal (sql changed) with approval_token_mismatch, and never executes the tampered SQL (AC-004 — TOCTOU)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal();
    const tampered: WriteProposal = { ...proposal, sql: "DROP TABLE customers" };

    const outcome = await connector.executeApprovedWrite(tampered, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("approval_token_mismatch");
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("rejects an expired proposal with proposal_expired even with the correct token (AC-005, REQ-009)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const outcome1 = proposeWrite(DML, { ttlMs: 1 });
    if (isConnectorError(outcome1)) throw new Error("test setup failure");
    const proposal = outcome1;
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(proposal.expiresAt + 1);

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);
    dateNowSpy.mockRestore();

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("proposal_expired");
    }
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it("rejects a second executeApprovedWrite call on an already-consumed proposal (AC-006, REQ-006/011)", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal();

    const first = await connector.executeApprovedWrite(proposal, proposal.approvalToken);
    expect(isConnectorError(first)).toBe(false);

    const second = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(second)).toBe(true);
    if (isConnectorError(second)) {
      expect(second.reason).toBe("proposal_already_consumed");
    }
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it("surfaces a structured error (not an unhandled exception) when the underlying query fails", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery.mockRejectedValue(new Error("constraint violation"));
    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal();

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(true);
  });

  it("verifyApprovalToken independently confirms the token this adapter accepted", async () => {
    mockConnect.mockResolvedValue({ release: mockRelease, query: mockQuery });
    mockQuery.mockResolvedValue({ rowCount: 1 });
    const connector = new PostgresConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal();

    expect(verifyApprovalToken(proposal, proposal.approvalToken)).toBe(true);
    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);
    expect(isConnectorError(outcome)).toBe(false);
  });
});
