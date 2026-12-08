import { describe, expect, it, afterEach, vi } from "vitest";
import { EnvCredentialStore } from "../src/credentials/EnvCredentialStore.js";

describe("EnvCredentialStore (M7, REQ-008 — env-var-backed CredentialStore)", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("builds a ConnectionConfig from <PREFIX>_{HOST,PORT,USER,PASSWORD,DATABASE} env vars", async () => {
    vi.stubEnv("PG_PRIMARY_HOST", "db.internal");
    vi.stubEnv("PG_PRIMARY_PORT", "5432");
    vi.stubEnv("PG_PRIMARY_USER", "app");
    vi.stubEnv("PG_PRIMARY_PASSWORD", "s3cret");
    vi.stubEnv("PG_PRIMARY_DATABASE", "appdb");

    const store = new EnvCredentialStore();
    const config = await store.getCredentials("PG_PRIMARY");

    expect(config).toEqual({
      host: "db.internal",
      port: 5432,
      user: "app",
      password: "s3cret",
      database: "appdb"
    });
  });

  it("includes connectTimeoutMs when <PREFIX>_CONNECT_TIMEOUT_MS is set", async () => {
    vi.stubEnv("ORA_PRIMARY_HOST", "oracle.internal");
    vi.stubEnv("ORA_PRIMARY_PORT", "1521");
    vi.stubEnv("ORA_PRIMARY_USER", "app");
    vi.stubEnv("ORA_PRIMARY_PASSWORD", "s3cret");
    vi.stubEnv("ORA_PRIMARY_DATABASE", "ORCLPDB1");
    vi.stubEnv("ORA_PRIMARY_CONNECT_TIMEOUT_MS", "8000");

    const store = new EnvCredentialStore();
    const config = await store.getCredentials("ORA_PRIMARY");

    expect(config.connectTimeoutMs).toBe(8000);
  });

  it("rejects when one or more required env vars are missing, naming them", async () => {
    vi.stubEnv("PG_PRIMARY_HOST", "db.internal");
    // PORT, USER, PASSWORD, DATABASE intentionally left unset

    const store = new EnvCredentialStore();

    await expect(store.getCredentials("PG_PRIMARY")).rejects.toThrow(/PG_PRIMARY_PORT/);
  });

  it("rejects when <PREFIX>_PORT is not a valid number", async () => {
    vi.stubEnv("PG_PRIMARY_HOST", "db.internal");
    vi.stubEnv("PG_PRIMARY_PORT", "not-a-number");
    vi.stubEnv("PG_PRIMARY_USER", "app");
    vi.stubEnv("PG_PRIMARY_PASSWORD", "s3cret");
    vi.stubEnv("PG_PRIMARY_DATABASE", "appdb");

    const store = new EnvCredentialStore();

    await expect(store.getCredentials("PG_PRIMARY")).rejects.toThrow(/PG_PRIMARY_PORT/);
  });
});
