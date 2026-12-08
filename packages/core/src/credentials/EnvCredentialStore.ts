import type { ConnectionConfig } from "../connector/Connector.js";
import type { CredentialStore } from "./CredentialStore.js";

const REQUIRED_SUFFIXES = ["HOST", "PORT", "USER", "PASSWORD", "DATABASE"] as const;

/**
 * Default {@link CredentialStore} implementation — reads connection
 * parameters from environment variables (REQ-008: no plaintext credentials
 * in any version-controlled file). The key passed to {@link getCredentials}
 * is a prefix; the five required variables are `<prefix>_HOST`,
 * `<prefix>_PORT`, `<prefix>_USER`, `<prefix>_PASSWORD`, `<prefix>_DATABASE`.
 * An optional `<prefix>_CONNECT_TIMEOUT_MS` populates
 * {@link ConnectionConfig.connectTimeoutMs}.
 */
export class EnvCredentialStore implements CredentialStore {
  async getCredentials(prefix: string): Promise<ConnectionConfig> {
    const values: Record<string, string | undefined> = {};
    const missing: string[] = [];

    for (const suffix of REQUIRED_SUFFIXES) {
      const envName = `${prefix}_${suffix}`;
      const value = process.env[envName];
      values[suffix] = value;
      if (!value) {
        missing.push(envName);
      }
    }

    if (missing.length > 0) {
      throw new Error(
        `EnvCredentialStore: missing required environment variable(s): ${missing.join(", ")}`
      );
    }

    const portEnvName = `${prefix}_PORT`;
    const port = Number(values.PORT);
    if (Number.isNaN(port)) {
      throw new Error(`EnvCredentialStore: ${portEnvName} is not a valid number: "${values.PORT}"`);
    }

    const config: ConnectionConfig = {
      host: values.HOST as string,
      port,
      user: values.USER as string,
      password: values.PASSWORD as string,
      database: values.DATABASE as string
    };

    const timeoutRaw = process.env[`${prefix}_CONNECT_TIMEOUT_MS`];
    if (timeoutRaw) {
      const timeoutMs = Number(timeoutRaw);
      if (!Number.isNaN(timeoutMs)) {
        config.connectTimeoutMs = timeoutMs;
      }
    }

    return config;
  }
}
