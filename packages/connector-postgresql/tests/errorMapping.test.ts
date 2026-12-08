import { describe, expect, it } from "vitest";
import { mapPgError } from "../src/errorMapping.js";

describe("mapPgError (M6, REQ-007 — structured connection-error classification)", () => {
  it("classifies SQLSTATE 28P01 (invalid_password) as auth_failed", () => {
    const err = new Error("password authentication failed for user \"testuser\"");
    (err as NodeJS.ErrnoException).code = "28P01";
    expect(mapPgError(err).reason).toBe("auth_failed");
  });

  it("classifies ECONNREFUSED as unreachable", () => {
    const err = new Error("connect ECONNREFUSED 127.0.0.1:5432");
    (err as NodeJS.ErrnoException).code = "ECONNREFUSED";
    expect(mapPgError(err).reason).toBe("unreachable");
  });

  it("classifies ETIMEDOUT as timeout", () => {
    const err = new Error("Connection terminated due to connection timeout");
    (err as NodeJS.ErrnoException).code = "ETIMEDOUT";
    expect(mapPgError(err).reason).toBe("timeout");
  });

  it("classifies an unrecognized error as unknown rather than crashing", () => {
    const err = new Error("some unrelated pg driver error");
    expect(mapPgError(err).reason).toBe("unknown");
  });

  it("never throws — always returns a structured ConnectorError, even for a non-Error value", () => {
    expect(() => mapPgError("not an Error instance")).not.toThrow();
    expect(mapPgError("not an Error instance").status).toBe("error");
  });
});
