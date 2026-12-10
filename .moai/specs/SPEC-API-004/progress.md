# SPEC-API-004 Progress

SPEC-ID: SPEC-API-004
Phase: plan
Depends on: SPEC-DB-003 (completed), SPEC-API-002 (completed)

## §E.1 Plan-phase Audit-Ready Signal

plan_status: audit-ready
plan_complete_at: 2026-12-10
artifacts: spec.md, plan.md, acceptance.md

## §F Phase 4 Mode Selection

- tier: M (3 artifacts: spec.md + plan.md + acceptance.md)
- scope: 4 files (1 new tool file, 1 schema extension, 1 server registration, 1 new test file) + 1 existing test file updated (server.test.ts tool-count assertion)
- domain count: 1 (TypeScript/mcp-server, single package)
- file language mix: 100% TypeScript
- concurrency benefit: LOW — coding-heavy, tightly coupled single-file sequence (schema → handler → registration)
- Decision: serial — single sequential delegation, no `Agent()` fan-out required; this agent executed directly.

## §E.2 Run-phase Evidence

### M1 — Zod schemas (REQ-001, REQ-009, REQ-012, REQ-002, REQ-003)

- File: `packages/mcp-server/src/schemas/connections.ts` — added `executeCrossEngineQueryInputShape` (subqueries as a `z.tuple([...,...])`, enforcing exactly 2; each subquery's `connectionId: z.string().min(1)`) and `executeCrossEngineQueryOutputShape` (nested discriminated union: `status` → `ok` | `error`; `error.source` → `connection_resolution` | `core`).

### M2 — Handler (REQ-002 through REQ-008)

- File: `packages/mcp-server/src/tools/execute-cross-engine-query.ts` — `buildExecuteCrossEngineQueryResult(registry, subqueries, join)`: parallel `Promise.all` resolution of both `connectionId`s via `registry.resolveConnector()`; on any resolution failure, returns `source: "connection_resolution"` + disconnects whichever side resolved, without calling `executeCrossEngineQuery`; on both resolved, delegates to `@dbmind/core`'s `executeCrossEngineQuery` unmodified and disconnects both connectors in a `finally` block regardless of outcome.
- `registerExecuteCrossEngineQueryTool(server, registry)` registers the tool with the SDK's `registerTool`.

### M3 — Server registration (REQ-001)

- File: `packages/mcp-server/src/server.ts` — added import + `registerExecuteCrossEngineQueryTool(server, registry)` call inside `createServer()`.

### M4 — Tests, coverage, MX tags

- File: `packages/mcp-server/tests/tools/execute-cross-engine-query.test.ts` (new, 13 tests) — covers AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007, AC-008, AC-009, AC-009b, AC-011, AC-012 (+1 schema control-case test).
- File: `packages/mcp-server/tests/server.test.ts` — updated the pre-existing "registers exactly 3 tools" assertion to 4 tools (necessary consequence of M3; no other content in this file changed).
- `@MX:ANCHOR` added to `buildExecuteCrossEngineQueryResult` (fan_in >= 3 expected: `registerExecuteCrossEngineQueryTool` + the test suite). `server.ts`'s existing `@MX:ANCHOR`/`@MX:SPEC` comment on `createServer` updated to name all 4 registered tools and both owning SPECs.

## §E.3 Run-phase Audit-Ready Signal

run_status: audit-ready
run_complete_at: 2026-12-10
ac_pass_count: 13 (AC-001, AC-002, AC-003, AC-004, AC-005, AC-006, AC-007, AC-008, AC-009, AC-009b, AC-010 [code-review], AC-011, AC-012)
ac_fail_count: 0
new_warnings_or_lints_introduced: 0
total_run_phase_files: 5 (4 new/modified source+schema+server files, 2 test files [1 new, 1 modified]) — see §E.2 for exact list
full_suite_regression: 189 → 202 tests passing (24 files), 0 failures

## §E.4 Sync-phase Audit-Ready Signal

sync_status: audit-ready
sync_complete_at: 2026-12-10
sync_commit_sha: pending-backfill-SPEC-API-004
changelog_entry_position: CHANGELOG.md [Unreleased] § Added, appended after the SPEC-DB-003 entry
readme_updated: true (구현된 기능 § MCP 서버 — 4번째 도구 `execute_cross_engine_query` 추가, § 이종 엔진 교차 질의 섹션을 SPEC-DB-003 + SPEC-API-004 공동 소유로 갱신)
mx_tags_validated: true (`@MX:ANCHOR` + `@MX:REASON` + `@MX:SPEC` already present on `buildExecuteCrossEngineQueryResult` from run-phase M4; validated during sync, no additions needed)
frontmatter_status_transitions:
  spec.md: in-progress → completed
b12_self_test_a: "grep -c 'SPEC-API-004' CHANGELOG.md" → 0 (pre-emission; no duplicate)
b12_self_test_b: "grep -oE 'AC-([A-Z0-9]+-)*[0-9]+' acceptance.md | sort -u | wc -l" → 12 distinct tokens (AC-001~AC-012; AC-009b is a 13th criterion not captured by this regex shape — total AC count referenced in CHANGELOG is 13, matching progress.md §E.3 ac_pass_count)
b12_self_test_c: file paths cited in CHANGELOG verified via `ls` against packages/mcp-server/src/{tools/execute-cross-engine-query.ts,schemas/connections.ts,server.ts}
