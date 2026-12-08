import type { ConnectionConfig } from "../connector/Connector.js";

/**
 * Pluggable credential-retrieval abstraction (plan.md §2.3, REQ-008).
 *
 * MVP ships one implementation — {@link EnvCredentialStore} (environment
 * variables, the default). The interface exists so a future local-encrypted-
 * store implementation can be swapped in without touching call sites; no
 * second implementation is required by this SPEC (spec.md §3: "환경변수
 * 또는 로컬 암호화 저장소" — the pluggable interface satisfies the "또는"
 * by design, MVP default is env-only).
 */
export interface CredentialStore {
  /**
   * Resolve a {@link ConnectionConfig} for the given logical connection key
   * (e.g. an env-var prefix for {@link EnvCredentialStore}). Rejects when
   * the credentials cannot be resolved.
   */
  getCredentials(key: string): Promise<ConnectionConfig>;
}
