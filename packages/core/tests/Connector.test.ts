import { describe, expect, it } from "vitest";
import { isConnectionSuccess } from "../src/connector/Connector.js";
import { createConnectorError } from "../src/errors/ConnectorError.js";
import type { ConnectOutcome } from "../src/connector/Connector.js";

describe("Connector interface helpers (REQ-001)", () => {
  it("isConnectionSuccess narrows a connected outcome", () => {
    const outcome: ConnectOutcome = { status: "connected" };
    expect(isConnectionSuccess(outcome)).toBe(true);
  });

  it("isConnectionSuccess rejects an error outcome", () => {
    const outcome: ConnectOutcome = createConnectorError("timeout", "connect timed out");
    expect(isConnectionSuccess(outcome)).toBe(false);
  });
});
