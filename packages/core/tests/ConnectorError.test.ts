import { describe, expect, it } from "vitest";
import { createConnectorError, isConnectorError } from "../src/errors/ConnectorError.js";

describe("ConnectorError", () => {
  it("createConnectorError builds a structured error object (REQ-007)", () => {
    const err = createConnectorError("auth_failed", "invalid credentials");
    expect(err).toEqual({
      status: "error",
      reason: "auth_failed",
      message: "invalid credentials"
    });
  });

  it("isConnectorError returns true for a well-formed error", () => {
    const err = createConnectorError("unreachable", "host unreachable");
    expect(isConnectorError(err)).toBe(true);
  });

  it("isConnectorError returns false for a success value", () => {
    expect(isConnectorError({ status: "connected" })).toBe(false);
  });

  it("isConnectorError returns false for null/undefined/primitives", () => {
    expect(isConnectorError(null)).toBe(false);
    expect(isConnectorError(undefined)).toBe(false);
    expect(isConnectorError(42)).toBe(false);
    expect(isConnectorError("error")).toBe(false);
  });
});
