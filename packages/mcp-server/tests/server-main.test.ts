import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@modelcontextprotocol/sdk/server/stdio.js", () => {
  return {
    StdioServerTransport: vi.fn().mockImplementation(() => ({
      start: vi.fn().mockResolvedValue(undefined),
      close: vi.fn().mockResolvedValue(undefined),
      send: vi.fn().mockResolvedValue(undefined)
    }))
  };
});

describe("main() stdio bootstrap (M1)", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("builds a server and connects it to a StdioServerTransport without throwing", async () => {
    const { main } = await import("../src/server.js");

    await expect(main()).resolves.toBeUndefined();
  });
});
