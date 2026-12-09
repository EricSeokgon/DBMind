# SPEC-DB-003 Progress

SPEC-ID: SPEC-DB-003
Phase: run (in-progress)
Depends on: SPEC-DB-001 (completed), SPEC-API-002 (completed)

## §E.1 Plan-phase Audit-Ready Signal

plan_status: audit-ready
plan_complete_at: 2026-12-09
artifacts: spec.md, plan.md, acceptance.md

## §F Phase 4 Mode Selection

Input parameters: tier=M, scope≈5 files (packages/core/src/cross-engine/: executeCrossEngineQuery, type-compatibility gate, merge logic, tests), domain count=1 (TypeScript backend, extends @dbmind/core), file language mix=100% TypeScript, concurrency benefit=LOW (coding-heavy, sequential milestones), Agent Teams prereqs=not requested.

Mode evaluation:
- direct: not selected — non-trivial, new module
- fanout: not selected — single domain, coding-heavy
- sweep: not selected — not mechanical/uniform-transform
- serial: selected — single-domain coding-heavy extension of @dbmind/core

Decision: serial

Justification: Same rationale as SPEC-DB-001/SPEC-API-002. Dependencies confirmed satisfied: SPEC-DB-001 and SPEC-API-002 both status: completed.

## §E.2 Run-phase Evidence

### AC PASS/FAIL Matrix

| AC | Status | Verification Command | Actual Output |
|----|--------|----------------------|----------------|
| AC-001 (inner join merge) | PASS | `npx vitest run packages/core/tests/executeCrossEngineQuery.test.ts` | `✓ AC-001: normal inner join merges matching rows with namespaced columns` |
| AC-002 (left join, null fill) | PASS | same | `✓ AC-002: left join keeps every left row, nulling unmatched right columns` |
| AC-003 (partial failure reported) | PASS | same | `✓ AC-003: a failing right subquery is reported as a structured partial-failure error, not merged` |
| AC-004 (incompatible family rejected pre-execution) | PASS | same | `✓ AC-004: rejects before executing either subquery when join-key families are incompatible` |
| AC-005 (coercion bypass) | PASS | same | `✓ AC-005: an explicit coercion directive allows merge via coercion-normalized comparison` |
| AC-006 (same-family value normalization) | PASS | same | `✓ AC-006: same family, different driver representation still matches via value normalization` |
| AC-007 (empty result is not an error) | PASS | same | `✓ AC-007: no matching rows is a well-formed empty result, not an error` |
| AC-008 (diagnostics row counts, optional) | PASS | same | `✓ AC-008: diagnostics option reports per-engine pre-merge row counts` |
| AC-009 (NL passthrough, byte-identical) | PASS | same | `✓ AC-009: a natural-language subquery string is forwarded byte-identical, with no NL processing` |
| AC-010 (no SQL-level join constructed) | PASS | same | `✓ AC-010: each subquery's original SQL is forwarded independently — no SQL-level join is constructed` |
| AC-011 (read-only boundary propagated unchanged) | PASS | same | `✓ AC-011: an existing read-only-boundary rejection propagates unchanged as a subquery_failed error` |

All 11 AC PASS. Full test file: 11/11 passed (verbatim output in E1 of the final report).

### Build / Coverage / Lint

- `npx tsc --build --force` → exit 0 (no type errors across the workspace)
- `npx eslint packages/core/src packages/core/tests` → exit 0 (no warnings)
- `npx vitest run --coverage` on the 4 new test files → `cross-engine` module: 95.67% stmts / 85.29% branch / 100% funcs / 95.67% lines (threshold 85% — PASS)
- Full repo suite: `npx vitest run` → 23 files / 189 tests passed (0 failed)

### Scope discipline verification

- `git diff --stat packages/mcp-server` → empty (core-only, plan.md §2.1/§6 honored)
- `git diff --stat packages/core/src/connector packages/core/src/schema packages/connector-postgresql packages/connector-oracle` → empty (SPEC-DB-001 existing interfaces untouched)
- `grep -rn 'AskUserQuestion' packages/core/src/cross-engine` → no matches (subagent boundary clean)

## §E.3 Run-phase Audit-Ready Signal

run_status: complete
run_complete_at: 2026-12-09
commits:
- 23c89f0 feat(SPEC-DB-003): M1 CrossEngine 타입 정의 (types.ts)
- 5778f64 feat(SPEC-DB-003): M2 join-key family 호환성 검증 + 값 정규화 (compatibility.ts, normalize.ts)
- cb9f885 feat(SPEC-DB-003): M3/M4/M6 executeCrossEngineQuery 본체 + 공개 export (core-only)
branch: worktree-agent-a6d4622c48059dd7b (L1 session worktree — runtime auto-isolated despite no-worktree instruction; orchestrator to integrate)
ac_pass_count: 11
ac_fail_count: 0
new_warnings_or_lints_introduced: 0

## §E.4 Sync-phase Audit-Ready Signal

sync_status: audit-ready
sync_complete_at: 2026-12-09
sync_commit_sha: pending-backfill-SPEC-DB-003-sync
status_transition: in-progress -> completed
artifacts_updated:
- CHANGELOG.md (Unreleased — SPEC-DB-003 entry, core-only / MCP-노출 보류 명시)
- README.md (이종 엔진 교차 질의 — Cross-Engine Query 섹션 추가)
- packages/core/src/cross-engine/compatibility.ts (@MX:NOTE 추가 — join-key 호환성 게이트)
- .moai/specs/SPEC-DB-003/spec.md (frontmatter status: in-progress -> completed)
- .moai/specs/SPEC-DB-003/progress.md (§E.4 작성)
notes: MX 검증 결과 executeCrossEngineQuery(ANCHOR)/types.ts(ANCHOR)는 기존 태그로 충분; compatibility.ts의 checkJoinKeyCompatibility는 fan_in=1(단일 호출자)이라 ANCHOR 기준(>=3) 미달 — NOTE로 추가함.
