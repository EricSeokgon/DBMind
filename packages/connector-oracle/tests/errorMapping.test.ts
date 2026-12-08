import { describe, expect, it } from "vitest";
import { mapOracleError } from "../src/errorMapping.js";

describe("mapOracleError (M6, REQ-007 — structured connection-error classification)", () => {
  it("classifies ORA-01017 (invalid username/password) as auth_failed", () => {
    const err = new Error("ORA-01017: invalid username/password; logon denied");
    expect(mapOracleError(err).reason).toBe("auth_failed");
  });

  it("classifies ORA-12541 (TNS:no listener) as unreachable", () => {
    const err = new Error("ORA-12541: TNS:no listener");
    expect(mapOracleError(err).reason).toBe("unreachable");
  });

  it("classifies ORA-12170 (TNS:Connect timeout occurred) as timeout", () => {
    const err = new Error("ORA-12170: TNS:Connect timeout occurred");
    expect(mapOracleError(err).reason).toBe("timeout");
  });

  it("classifies an unrecognized ORA error as unknown rather than crashing", () => {
    const err = new Error("ORA-00001: unique constraint violated");
    expect(mapOracleError(err).reason).toBe("unknown");
  });

  it("never throws — always returns a structured ConnectorError, even for a non-Error value", () => {
    expect(() => mapOracleError("not an Error instance")).not.toThrow();
    expect(mapOracleError("not an Error instance").status).toBe("error");
  });
});
