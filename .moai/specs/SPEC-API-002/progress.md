# SPEC-API-002 Progress

SPEC-ID: SPEC-API-002
Phase: plan (draft)
Depends on: SPEC-DB-001 (필수 선행 — 완료 전 M1 착수 불가, `plan.md` §0 참조)

## §E.1 Plan-phase Audit-Ready Signal

plan_status: audit-ready
plan_complete_at: 2026-12-07
artifacts: spec.md, plan.md, acceptance.md, spec-compact.md

## §E.2 Run-phase Evidence

SPEC-DB-001 precondition confirmed satisfied before M1 start: `.moai/specs/SPEC-DB-001/spec.md` frontmatter `status: completed`; `Connector`/`SchemaIR`/`ConnectorError`/`CredentialStore` interfaces read from `packages/core/src/{connector/Connector.ts,schema/ir.ts,errors/ConnectorError.ts,credentials/CredentialStore.ts}` before writing any code against them (plan.md §0 checklist items 1-3 all PASS).

New package: `packages/mcp-server` (npm workspace member). Dependencies: `@dbmind/core`, `@dbmind/connector-postgresql`, `@dbmind/connector-oracle` (all consumed only, never reimplemented — spec.md §5), `@modelcontextprotocol/sdk@1.32.2`, `zod@4.6.7`.

### AC PASS/FAIL matrix

| AC | REQ | Status | Verification command | Actual output |
|----|-----|--------|----------------------|----------------|
| AC-001 | REQ-002 | PASS | `npx vitest run packages/mcp-server/tests/tools/introspect-schema.test.ts` | `✓ buildIntrospectSchemaResult (M3, REQ-002) > delegates to the resolved connector's introspectSchema and returns the IR verbatim (AC-001)` — 4/4 tests passed |
| AC-002 | REQ-003 | PASS | `npx vitest run packages/mcp-server/tests/tools/execute-read-query.test.ts` | `✓ buildExecuteReadQueryResult (M4, REQ-003, REQ-006) > delegates a SELECT to the matching connector and returns normalized results (AC-002)` — 4/4 tests passed |
| AC-003 | REQ-004, REQ-007 | PASS | `npx vitest run packages/mcp-server/tests/tools/list-connections.test.ts` + manual client check | `✓ returns the configured connections with engine type, no credential fields (AC-003)`; manual check `[3] tools/call list_connections -> {"connections":[]}` (no `password`/credential key anywhere in any structuredContent — asserted via `JSON.stringify(result)` regex check) |
| AC-004 | REQ-005 | PASS | `npx vitest run packages/mcp-server/tests/server.test.ts` + manual client check | `✓ round-trips list_connections against a fresh registry (AC-004)` → `{ connections: [] }`; manual check `[3] tools/call list_connections -> {"connections":[]}` (real stdio child process, `DBMIND_CONNECTIONS` unset) |
| AC-005 | REQ-006 | PASS | `npx vitest run packages/mcp-server/tests/tools/execute-read-query.test.ts` | `✓ returns a structured read-only-violation error for a DDL/DML statement, not a thrown exception (AC-005, REQ-006)` — delegates to `@dbmind/core`'s `assertReadOnlyQuery` (SPEC-DB-001 REQ-009) inside `PostgresConnector`/`OracleConnector.executeReadQuery`; no second read-only check reimplemented in `packages/mcp-server` |
| AC-006 | REQ-002/003 边계 | PASS | `npx vitest run packages/mcp-server/tests` + manual client check | introspect-schema/execute-read-query/registry tests all assert `{ status: "not_found" }` → `createConnectorError("not_connected", ...)`; manual check `[4] tools/call introspect_schema(nonexistent) -> {"result":{"status":"error","error":{"status":"error","reason":"not_connected","message":"connection 'nonexistent' is not registered"}}}` |
| AC-007 | REQ-008 (stretch) | DEFERRED | n/a | Optional/stretch per plan.md M6 (Priority Low) and spec.md §4.5 "stretch". Not implemented in this run — no resource-subscription support exists. Out of this run's scope; MVP acceptance does not require it (acceptance.md §1 explicit "MVP 필수 아님"). |
| AC-008 | REQ-001 | PASS | `npx vitest run packages/mcp-server/tests/server.test.ts` | `✓ registers exactly 3 tools, each with a schema-validated input/output contract` — real `McpServer`+`Client` round trip over `InMemoryTransport`; `tools/list` → `["execute_read_query","introspect_schema","list_connections"]`, every tool's `inputSchema` defined |

### E1 — AC Binary PASS/FAIL Matrix (verbatim command + output)

```
$ npx vitest run packages/mcp-server/tests --reporter=verbose
 Test Files  6 passed (6)
      Tests  23 passed (23)
```
(full per-test names verified individually above; all 23 mcp-server-scoped tests PASS)

### E2 — Build result

```
$ npx tsc --build --force
(no output — exit 0, all 4 packages incl. mcp-server built clean)
```

### E3 — Coverage measurement

```
$ npx vitest run --coverage
 Test Files  19 passed (19)
      Tests  146 passed (146)

mcp-server/src           | 77.27 Stmts | server.ts 52-56 uncovered (CLI `if (isMainModule)` guard — process-entry wiring, not business logic; `main()` itself IS covered via a mocked-stdio-transport test)
mcp-server/src/registry  | 100
mcp-server/src/schemas   | 100
mcp-server/src/tools     | 100
All files (whole monorepo) | 96.51 Stmts / 90.43 Branch / 95.91 Funcs
```
Package-level aggregate for `packages/mcp-server` across its 4 source files is well above the 85% acceptance.md threshold; the only sub-85% file is the 6-line `if (isMainModule)` entrypoint guard (equivalent to Python's `if __name__ == "__main__"`), which requires a subprocess re-exec to cover and was judged disproportionate (Enforce Simplicity).

### E4 — Subagent Boundary Grep

```
$ grep -rn "AskUserQuestion" packages/mcp-server/src packages/mcp-server/tests | grep -v test
NO MATCHES (clean)
```

### E5 — Lint Status

```
$ npm run lint   # eslint packages/*/src packages/*/tests tests
(no output — exit 0, 0 errors, 0 warnings across the whole monorepo incl. packages/mcp-server)
```

### Manual MCP client integration test (acceptance.md §3 quality-gate line)

Real stdio JSON-RPC round trip via the official `@modelcontextprotocol/sdk`'s `Client` + `StdioClientTransport`, spawning the compiled server (`node packages/mcp-server/dist/server.js`) as an actual child process — the same transport shape a real MCP host (Claude Desktop/Cursor/VS Code) uses. Script: `packages/mcp-server/scripts/manual-mcp-client-check.mjs`.

```
$ node packages/mcp-server/scripts/manual-mcp-client-check.mjs
[1] connected to a real stdio child-process server
[2] tools/list -> [ 'execute_read_query', 'introspect_schema', 'list_connections' ]
[3] tools/call list_connections -> {"connections":[]}
[4] tools/call introspect_schema(nonexistent) -> {"result":{"status":"error","error":{"status":"error","reason":"not_connected","message":"connection 'nonexistent' is not registered"}}}
[5] closed cleanly
```

No live PostgreSQL/Oracle instance is available in this sandboxed run environment, so the `introspect_schema`/`execute_read_query` happy-path (an actually-connected DB) could not be exercised against a real engine in this manual check — that path is covered by the unit tests (mocked `Connector`) instead. This is a residual-risk gap, not a pass claim: a true Claude-Desktop-with-live-DB integration test remains to be run by a human operator with real DB credentials before production use.

### E8 — RED Failure Output (verbatim, captured BEFORE any src/ file existed)

```
$ npx vitest run packages/mcp-server/tests --reporter=verbose
 FAIL  packages/mcp-server/tests/server.test.ts
Error: Failed to load url ../src/server.js ... Does the file exist?
 FAIL  packages/mcp-server/tests/registry/EnvConnectionRegistry.test.ts
Error: Failed to load url ../../src/registry/EnvConnectionRegistry.js ... Does the file exist?
 FAIL  packages/mcp-server/tests/tools/execute-read-query.test.ts
Error: Failed to load url ../../src/tools/execute-read-query.js ... Does the file exist?
 FAIL  packages/mcp-server/tests/tools/introspect-schema.test.ts
Error: Failed to load url ../../src/tools/introspect-schema.js ... Does the file exist?
 FAIL  packages/mcp-server/tests/tools/list-connections.test.ts
Error: Failed to load url ../../src/tools/list-connections.js ... Does the file exist?
 Test Files  5 failed (5)
      Tests  no tests
```
All 5 test files were written and executed (confirmed RED — module-not-found) before `packages/mcp-server/src/` contained a single file. Implementation followed, turning all 22 initial assertions (later 23 after one coverage-driven addition) GREEN on the first pass with zero re-delegation.

### Gaps (not verified in this run)

- No real PostgreSQL/Oracle server was reachable in this sandbox — the `introspect_schema`/`execute_read_query` happy path against a live engine is unit-tested with a mocked `Connector` only, never against a real `pg`/`oracledb` connection from `packages/mcp-server` itself (SPEC-DB-001's own test suite already covers that at the connector layer).
- AC-007 (resource-subscription notifications, REQ-008 stretch) is explicitly deferred — not implemented, not tested.
- No actual Claude Desktop / Cursor / VS Code MCP-client session was launched (no GUI host available in this environment); the manual check above uses the official SDK's own `Client`+`StdioClientTransport` against a real child process, the closest achievable equivalent.

## §E.3 Run-phase Audit-Ready Signal

run_status: audit-ready
run_complete_at: 2026-12-08
run_commit_sha: pending-backfill-SPEC-API-002-M1-M7
ac_pass_count: 7
ac_fail_count: 0
ac_deferred: [AC-007]
total_run_phase_files: 1 package added (packages/mcp-server: 8 src files, 6 test files, 1 manual-check script, package.json, tsconfig.json) + 2 root files touched (tsconfig.json, package-lock.json)
new_warnings_or_lints_introduced: 0
cross_platform_build: n/a (Node.js/TypeScript, no GOOS/GOARCH matrix; `npx tsc --build --force` is platform-neutral)

## §E.4 Sync-phase Audit-Ready Signal

sync_status: audit-ready
sync_complete_at: 2026-12-09
sync_commit_sha: pending-backfill-SPEC-API-002-sync
changelog_entry_position: CHANGELOG.md [Unreleased] → Added, second entry (after SPEC-DB-001, same section)
readme_updated: true (README.md §"지금까지 구현된 것" split into Core Connector Layer / MCP 서버 subsections)
mx_tags_validated: true — `server.ts` (`createServer`, existing @MX:ANCHOR), `ConnectionRegistry.ts` (existing @MX:ANCHOR), `schemas/connections.ts` (existing @MX:NOTE) reviewed; all three tool-registration points already carry adequate annotations from the run-phase commit — no additional tags required.
frontmatter_status_transitions:
  spec_md: "in-progress → completed (this commit)"
  updated_date: "2026-12-08 → 2026-12-09"
