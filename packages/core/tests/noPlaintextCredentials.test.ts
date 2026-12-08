import { describe, expect, it } from "vitest";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";

/**
 * AC-008 verification: no real .env secrets file is tracked by git, and no
 * production source file under each package's src directory (test fixtures
 * using fake credentials like "testpass" are expected and excluded)
 * contains a hardcoded real-looking secret pattern.
 *
 * This is a repo-hygiene scan, not a behavior-driven unit under strict
 * RED-GREEN TDD: there is no "wrong" starting behavior to redden against —
 * the repo already contains no secrets. Recorded transparently as
 * additive verification tooling (per the M6 precedent for errorMapping
 * coverage tests).
 */
describe("AC-008 — no plaintext credentials in version-controlled files", () => {
  it("no real .env secrets file is tracked by git (only .env.example, if any, is allowed)", () => {
    const tracked = execSync("git ls-files", { encoding: "utf-8" }).split("\n").filter(Boolean);
    const realEnvFiles = tracked.filter(
      (f) => /(^|\/)\.env(\.[^.]+)?$/.test(f) && !f.endsWith(".env.example")
    );
    expect(realEnvFiles).toEqual([]);
  });

  it("no hardcoded real-looking secret literal appears in each package's src production code", () => {
    const tracked = execSync("git ls-files 'packages/*/src/**/*.ts'", { encoding: "utf-8" })
      .split("\n")
      .filter(Boolean);

    // AWS access key id, PEM private key header, or a *literal string*
    // assigned to a password/secret/token-shaped field (as opposed to a
    // variable reference such as "password: config.password").
    const suspicious =
      /(AKIA[0-9A-Z]{16}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(password|secret|api_?key|token)\b\s*[:=]\s*["'][^"']{6,}["'])/i;

    const offenders: string[] = [];
    for (const file of tracked) {
      const content = readFileSync(file, "utf-8");
      if (suspicious.test(content)) {
        offenders.push(file);
      }
    }
    expect(offenders).toEqual([]);
  });
});
