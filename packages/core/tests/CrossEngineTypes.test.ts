import { describe, expect, it } from "vitest";
import { createCrossEngineError, isCrossEngineError } from "../src/cross-engine/types.js";
import type { CrossEngineOutcome, CrossEngineQueryResult } from "../src/cross-engine/types.js";
import { createConnectorError } from "../src/errors/ConnectorError.js";

describe("CrossEngineError (REQ-001, REQ-007)", () => {
  it("createCrossEngineError builds a structured error with required fields", () => {
    const error = createCrossEngineError("incompatible_join_key_types", "family mismatch");
    expect(error).toEqual({
      status: "error",
      reason: "incompatible_join_key_types",
      message: "family mismatch"
    });
  });

  it("createCrossEngineError carries failedSide + connectorError for subquery_failed (REQ-007)", () => {
    const connectorError = createConnectorError("unreachable", "host down");
    const error = createCrossEngineError("subquery_failed", "right subquery failed: host down", {
      failedSide: "right",
      connectorError
    });
    expect(error.failedSide).toBe("right");
    expect(error.connectorError).toBe(connectorError);
  });

  it("isCrossEngineError narrows a structured error", () => {
    const outcome: CrossEngineOutcome = createCrossEngineError("join_key_not_found", "missing column");
    expect(isCrossEngineError(outcome)).toBe(true);
  });

  it("isCrossEngineError rejects a successful CrossEngineQueryResult", () => {
    const outcome: CrossEngineOutcome = { columns: [], rows: [] } satisfies CrossEngineQueryResult;
    expect(isCrossEngineError(outcome)).toBe(false);
  });

  it("isCrossEngineError rejects non-object values", () => {
    expect(isCrossEngineError(null)).toBe(false);
    expect(isCrossEngineError("error")).toBe(false);
    expect(isCrossEngineError(undefined)).toBe(false);
  });
});
