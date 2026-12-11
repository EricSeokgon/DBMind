import { describe, expect, it, vi, beforeEach } from "vitest";
import { isConnectorError, proposeWrite } from "@dbmind/core";
import type { ConnectionConfig, WriteProposal } from "@dbmind/core";

// Mock `oracledb` so these are unit tests against the adapter's logic, not an
// integration test requiring a live Oracle server — same pattern as
// OracleConnector.test.ts.
const mockGetConnection = vi.fn();
const mockClose = vi.fn();
const mockExecute = vi.fn();

vi.mock("oracledb", () => {
  return {
    default: {
      getConnection: mockGetConnection,
      OUT_FORMAT_OBJECT: 4002
    },
    getConnection: mockGetConnection,
    OUT_FORMAT_OBJECT: 4002
  };
});

const { OracleConnector } = await import("../src/OracleConnector.js");

const validConfig: ConnectionConfig = {
  host: "localhost",
  port: 1521,
  user: "testuser",
  password: "testpass",
  database: "ORCLPDB1"
};

const DDL = "ALTER TABLE orders ADD (note VARCHAR2(200))";
const DML = "INSERT INTO orders (id, note) VALUES (1, 'x')";

function freshValidProposal(sql: string): WriteProposal {
  const outcome = proposeWrite(sql);
  if (isConnectorError(outcome)) {
    throw new Error("test setup failure: proposeWrite unexpectedly returned an error");
  }
  return outcome;
}

describe("OracleConnector.executeApprovedWrite (SPEC-DB-005 M6)", () => {
  beforeEach(() => {
    mockGetConnection.mockReset();
    mockClose.mockReset();
    mockExecute.mockReset();
  });

  it("returns a structured not_connected error when called before connect() (AC-009, REQ-012)", async () => {
    const connector = new OracleConnector();
    const proposal = freshValidProposal(DDL);

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("not_connected");
    }
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("executes a DDL write proposal and reports a success result (AC-002 — DDL through the same two-phase gate)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute.mockResolvedValue({ rowsAffected: 0 });
    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal(DDL);

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.status).toBe("executed");
    }
  });

  it("passes { autoCommit: true } explicitly to connection.execute() for a DML write (AC-010, plan.md §2.5 — node-oracledb autoCommit defaults false)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute.mockResolvedValue({ rowsAffected: 1 });
    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal(DML);

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(false);
    if (!isConnectorError(outcome)) {
      expect(outcome.rowsAffected).toBe(1);
    }
    expect(mockExecute).toHaveBeenCalledWith(
      proposal.sql,
      expect.anything(),
      expect.objectContaining({ autoCommit: true })
    );
  });

  it("rejects with approval_token_mismatch for an unrelated token, and never executes (AC-003, REQ-010/019)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal(DDL);

    const outcome = await connector.executeApprovedWrite(proposal, "a".repeat(64));

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("approval_token_mismatch");
    }
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("rejects a content-tampered proposal (sql changed) with approval_token_mismatch, and never executes the tampered SQL (AC-004 — TOCTOU)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal(DDL);
    const tampered: WriteProposal = { ...proposal, sql: "DROP TABLE orders" };

    const outcome = await connector.executeApprovedWrite(tampered, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("approval_token_mismatch");
    }
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("rejects an expired proposal with proposal_expired even with the correct token (AC-005, REQ-009)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const outcome1 = proposeWrite(DDL, { ttlMs: 1 });
    if (isConnectorError(outcome1)) throw new Error("test setup failure");
    const proposal = outcome1;
    const dateNowSpy = vi.spyOn(Date, "now").mockReturnValue(proposal.expiresAt + 1);

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);
    dateNowSpy.mockRestore();

    expect(isConnectorError(outcome)).toBe(true);
    if (isConnectorError(outcome)) {
      expect(outcome.reason).toBe("proposal_expired");
    }
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it("rejects a second executeApprovedWrite call on an already-consumed proposal (AC-006, REQ-006/011)", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute.mockResolvedValue({ rowsAffected: 1 });
    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal(DML);

    const first = await connector.executeApprovedWrite(proposal, proposal.approvalToken);
    expect(isConnectorError(first)).toBe(false);

    const second = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(second)).toBe(true);
    if (isConnectorError(second)) {
      expect(second.reason).toBe("proposal_already_consumed");
    }
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it("surfaces a structured error (not an unhandled exception) when the underlying execute fails", async () => {
    mockGetConnection.mockResolvedValue({ close: mockClose, execute: mockExecute });
    mockExecute.mockRejectedValue(new Error("ORA-00001: unique constraint violated"));
    const connector = new OracleConnector();
    await connector.connect(validConfig);
    const proposal = freshValidProposal(DML);

    const outcome = await connector.executeApprovedWrite(proposal, proposal.approvalToken);

    expect(isConnectorError(outcome)).toBe(true);
  });
});
