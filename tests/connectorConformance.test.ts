import { describe, expect, it } from "vitest";
import { PostgresConnector } from "@dbmind/connector-postgresql";
import { OracleConnector } from "@dbmind/connector-oracle";

/**
 * AC-010 — Connector 공통 인터페이스 구조 검증 (REQ-001).
 *
 * Verifies that both adapters expose EXACTLY the Connector methods as their
 * public surface (no extra public methods, nothing missing). The
 * complementary half of AC-010 — that each method's parameter/return types
 * are engine-neutral (no `pg.Pool` / `oracledb.Connection` leaking into the
 * public signature) — is enforced at COMPILE time: `PostgresConnector` and
 * `OracleConnector` both declare `implements Connector`, and `npx tsc -b`
 * passing for both packages (recorded in every milestone's self-verification
 * above) is itself the evidence that neither class's method signatures could
 * have leaked an engine-specific type, since doing so would make the class
 * un-assignable to the `Connector` interface and fail compilation.
 *
 * SPEC-DB-005 (REQ-002) extended the `Connector` interface with a 5th
 * method, `executeApprovedWrite` — the confirm half of the write-approval
 * gate. The method count below was updated from 4 to 5 to reflect that
 * intentional, system-wide interface extension; the structural invariant
 * this test enforces ("exactly the Connector interface's methods, no more
 * no less") is unchanged.
 */
const REQUIRED_METHODS = [
  "connect",
  "disconnect",
  "introspectSchema",
  "executeReadQuery",
  "executeApprovedWrite"
].sort();

describe("AC-010 — Connector 공통 인터페이스 구조 검증 (REQ-001, SPEC-DB-005 REQ-002)", () => {
  it("PostgresConnector exposes exactly the 5 Connector methods as its public surface", () => {
    const instance = new PostgresConnector();
    const prototypeMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(instance))
      .filter((name) => name !== "constructor")
      .sort();
    expect(prototypeMethods).toEqual(REQUIRED_METHODS);
  });

  it("OracleConnector exposes exactly the 5 Connector methods as its public surface", () => {
    const instance = new OracleConnector();
    const prototypeMethods = Object.getOwnPropertyNames(Object.getPrototypeOf(instance))
      .filter((name) => name !== "constructor")
      .sort();
    expect(prototypeMethods).toEqual(REQUIRED_METHODS);
  });

  it("both adapters' Connector methods are callable functions", () => {
    const pg = new PostgresConnector();
    const oracle = new OracleConnector();
    for (const method of REQUIRED_METHODS) {
      expect(typeof (pg as unknown as Record<string, unknown>)[method]).toBe("function");
      expect(typeof (oracle as unknown as Record<string, unknown>)[method]).toBe("function");
    }
  });
});
