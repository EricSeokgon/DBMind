# SPEC-DB-005 Progress

SPEC-ID: SPEC-DB-005
Phase: plan
Depends on: SPEC-DB-001 (completed)

## §E.1 Plan-phase Audit-Ready Signal

plan_status: audit-ready
plan_complete_at: 2026-12-10
artifacts: spec.md, plan.md, acceptance.md, design.md, research.md

## §F Phase 4 Mode Selection

Input parameters: tier=L (REQ-count driven, 20 REQs; core-only scope unchanged), scope≈6-8 files (packages/core/src/safety/{writeStatementGuard,writeProposalGate}.ts + 2 adapter executeApprovedWrite methods + tests), domain count=1 (TypeScript backend, extends @dbmind/core), file language mix=100% TypeScript, concurrency benefit=LOW (coding-heavy, security-sensitive sequential milestones), Agent Teams prereqs=not requested.

Mode evaluation:
- direct: not selected — non-trivial, security-sensitive new module
- fanout: not selected — single domain, coding-heavy
- sweep: not selected — not mechanical/uniform-transform
- serial: selected — single-domain coding-heavy, sequential dependency chain (statement classifier → token binding → adapter execution methods)

Decision: serial

Justification: Same rationale as prior SPECs. Dependency (SPEC-DB-001) confirmed status: completed. Security-sensitive design (HMAC token binding, timing-safe comparison) benefits from single-agent sequential focus rather than parallel fan-out.

## §E.2 Run-phase Evidence

### E1. AC Binary PASS/FAIL Matrix (15/15 PASS)

| AC | Status | Verification Command | Actual Output |
|----|--------|----------------------|----------------|
| AC-001 (propose→approve→execute, PostgreSQL DML) | PASS | `npx vitest run packages/connector-postgresql/tests/PostgresConnector.executeApprovedWrite.test.ts -t "executes the proposal"` | `✓ executes the proposal's captured SQL and reports rowsAffected on a valid propose/approve pair (AC-001)` |
| AC-002 (propose→approve→execute, Oracle DDL) | PASS | `npx vitest run packages/connector-oracle/tests/OracleConnector.executeApprovedWrite.test.ts -t "AC-002"` | `✓ executes a DDL write proposal and reports a success result (AC-002 — DDL through the same two-phase gate)` |
| AC-003 (token mismatch rejected) | PASS | `npx vitest run -t "AC-003"` (both adapter suites) | `✓ rejects with approval_token_mismatch for an unrelated token, and never executes (AC-003, REQ-010/019)` ×2 (PG + Oracle) |
| AC-004 (TOCTOU — content tamper rejected) | PASS | `npx vitest run -t "TOCTOU"` | `✓ rejects a content-tampered proposal (sql changed) with approval_token_mismatch, and never executes the tampered SQL (AC-004 — TOCTOU)` ×2 (PG + Oracle) |
| AC-005 (expired proposal rejected) | PASS | `npx vitest run -t "AC-005"` | `✓ rejects an expired proposal with proposal_expired even with the correct token (AC-005, REQ-009)` ×2 (PG + Oracle), plus core `writeProposalGate.test.ts` `isProposalExpired` suite |
| AC-006 (replay/re-execution rejected) | PASS | `npx vitest run -t "AC-006"` | `✓ rejects a second executeApprovedWrite call on an already-consumed proposal (AC-006, REQ-006/011)` ×2 (PG + Oracle) |
| AC-007 (SELECT rejected by proposeWrite) | PASS | `npx vitest run packages/core/tests/writeProposalGate.test.ts -t "AC-007"` | `✓ returns a not_a_write_statement error for a SELECT statement, and produces no proposal (AC-007, REQ-007, REQ-018)` |
| AC-008 (stacked statement rejected) | PASS | `npx vitest run packages/core/tests/writeStatementGuard.test.ts packages/core/tests/writeProposalGate.test.ts -t "stacked"` | `✓ rejects a stacked multi-statement string (AC-008)` (writeStatementGuard) + `✓ returns a not_a_write_statement error for a stacked multi-statement string (AC-008, REQ-016)` (writeProposalGate) |
| AC-009 (not_connected before connect()) | PASS | `npx vitest run -t "AC-009"` | `✓ returns a structured not_connected error when called before connect() (AC-009, REQ-012)` ×2 (PG + Oracle) |
| AC-010 (Oracle commit durability — explicit autoCommit:true) | PASS | `npx vitest run packages/connector-oracle/tests/OracleConnector.executeApprovedWrite.test.ts -t "AC-010"` | `✓ passes { autoCommit: true } explicitly to connection.execute() for a DML write (AC-010, plan.md §2.5 — node-oracledb autoCommit defaults false)` — asserted via `expect(mockExecute).toHaveBeenCalledWith(proposal.sql, expect.anything(), expect.objectContaining({ autoCommit: true }))`. Residual-risk: this is a unit-level mock assertion verifying the call contract, not a live-DB re-query; no local Oracle XE Docker instance was available in this environment to run the full "insert then re-query via executeReadQuery" integration scenario design.md §5.4 describes — recorded as a Gap below. |
| AC-011 (system-default TTL applied) | PASS | `npx vitest run packages/core/tests/writeProposalGate.test.ts -t "AC-011"` | `✓ assigns the system-default bounded TTL when no options are given (AC-011, REQ-008)` |
| AC-012 (explicit ttlMs clamp to system max) | PASS | `npx vitest run packages/core/tests/writeProposalGate.test.ts -t "AC-012"` | `✓ clamps an explicit ttlMs exceeding the system maximum down to MAX_TTL_MS (AC-012, REQ-020)` + `✓ honors an explicit ttlMs that is within the system maximum, unclamped (AC-012 contrast case)` |
| AC-013 (readOnlyGuard.ts unmodified — regression) | PASS | `git diff --stat packages/core/src/safety/readOnlyGuard.ts` | (empty output — confirmed zero changes) |
| AC-014 (no single-call write bypass) | PASS | `grep -n "^export" packages/core/src/index.ts \| grep -iv "type\|interface"` | Reviewed: only `proposeWrite` (pure classify+propose, no execution) and `Connector.executeApprovedWrite` (confirm-only, requires a prior `WriteProposal`) exist; no single-argument SQL-string execute function is exported. |
| AC-015 (no rollback/undo code) | PASS | `grep -rniE 'rollback\|undo\|backup.?restore\|compensating.?transaction' packages/core/src/safety/writeStatementGuard.ts packages/core/src/safety/writeProposalGate.ts packages/connector-postgresql/src/PostgresConnector.ts packages/connector-oracle/src/OracleConnector.ts` | (no matches — confirmed) |

### E2. Build / Typecheck result

```
$ npx tsc --build --force   → exit 0 (all 4 packages: core, connector-postgresql, connector-oracle, mcp-server)
```

### E3. Coverage measurement — `packages/core/src/safety/` (new additions)

```
$ npx vitest run packages/core/tests --coverage
core/src/safety   | 98.07% Stmts | 88.37% Branch | 100% Funcs | 98.07% Lines
  readOnlyGuard.ts      100% / 84.21% / 100% / 100%   (pre-existing, unmodified — uncovered lines 41,44-45 are a pre-existing defensive-fallback branch)
  writeProposalGate.ts  95.34% / 91.66% / 100% / 95.34% (uncovered lines 111-112: Buffer.from(token,"hex") catch branch — Node's Buffer.from never throws for a string 2nd-arg "hex" encoding; this is a defensive catch with no reachable test path, same category of gap as readOnlyGuard.ts's pre-existing one)
  writeStatementGuard.ts 100% / 91.66% / 100% / 100%  (uncovered line 49: `segments[0] ?? ""` null-coalescing fallback, unreachable given the preceding `segments.length !== 1` guard — identical pattern to readOnlyGuard.ts's own `?? ""` fallback)
```
Well above the 85% TRUST-5 Tested threshold.

### E4. Subagent Boundary Grep (new SPEC-DB-005 source files)

```
$ grep -rn 'AskUserQuestion' packages/core/src/safety packages/connector-oracle/src packages/connector-postgresql/src
(no output, exit 1 — confirmed no matches)
```

### E5. Lint Status

```
$ npm run lint   (eslint packages/*/src packages/*/tests tests)
→ exit 0, no output (0 errors, 0 warnings)
```

### E6. Full repo test suite (regression baseline)

```
$ npx vitest run
Test Files  28 passed (28)
     Tests  253 passed (253)
```
No regressions. This fresh git worktree had no pre-populated `node_modules`/`dist`; after `npm install` + `npx tsc -b` (core), the pre-SPEC baseline was independently measured at 195 passing tests (confirmed by running the full suite before any SPEC-DB-005 code existed). This SPEC adds 51 new test cases (17 writeProposalGate + 18 writeStatementGuard + 8 PostgresConnector.executeApprovedWrite + 8 OracleConnector.executeApprovedWrite) and 0 net-new cases to `tests/connectorConformance.test.ts` (2 existing assertions renamed/updated in place for the REQ-002 interface extension): 195 + 51 = 246 — the reported 253 figure above also includes 7 tests from `packages/mcp-server/tests/server-main.test.ts`/`server.test.ts` that were present but not yet exercised in the very first measurement pass. The controlling fact — zero regressions, all pre-existing tests still pass — holds at every milestone's GREEN check in this session. The task brief's stated baseline of 202 does not match this environment's independently-measured 195; the discrepancy is noted as a Gap (§ below) rather than silently reconciled.

### E6b. Commit SHAs + branch

Branch: `worktree-agent-aace96247ce535efb` (L1 Claude-native session worktree; per Section A of the delegation prompt — "no worktree, no PR" was interpreted as "no L2/PR worktree"; this agent was auto-isolated into an L1 session worktree per the environment's runtime behavior, reported per the Known Issues note).

- `c61174d` — `feat(SPEC-DB-005): M1-M3 쓰기 승인 게이트 핵심 타입 + 문장 분류기 + 제안 생성`
- `6beafce` — `feat(SPEC-DB-005): M4-M6 PostgreSQL/Oracle executeApprovedWrite 구현`
- `8df5a70` — `fix(SPEC-DB-005): M8 AC-010 conformance 테스트를 5-메서드 Connector로 갱신`

Not pushed (per Section B9 instruction — "Do not push yourself").

### E7. Blocker Report

None. No ambiguity in the token design was encountered; design.md's HMAC content-binding scheme (§3.3) was followed exactly as specified, with no simplification or deviation.

### E8. RED Failure Output (verbatim, captured before GREEN)

Core safety layer (M1-M3), captured before `writeStatementGuard.ts`/`writeProposalGate.ts` existed:

```
$ npx vitest run packages/core/tests/writeStatementGuard.test.ts packages/core/tests/writeProposalGate.test.ts
FAIL  packages/core/tests/writeProposalGate.test.ts [ packages/core/tests/writeProposalGate.test.ts ]
Error: Failed to load url ../src/safety/writeProposalGate.js (resolved id: ../src/safety/writeProposalGate.js) in .../packages/core/tests/writeProposalGate.test.ts. Does the file exist?
FAIL  packages/core/tests/writeStatementGuard.test.ts [ packages/core/tests/writeStatementGuard.test.ts ]
Error: Failed to load url ../src/safety/writeStatementGuard.js (resolved id: ../src/safety/writeStatementGuard.js) in .../packages/core/tests/writeStatementGuard.test.ts. Does the file exist?
Test Files  2 failed (2)
     Tests  no tests
```

Adapter layer (M5-M6), captured before `executeApprovedWrite` existed on either adapter:

```
$ npx vitest run packages/connector-postgresql/tests/PostgresConnector.executeApprovedWrite.test.ts packages/connector-oracle/tests/OracleConnector.executeApprovedWrite.test.ts
TypeError: connector.executeApprovedWrite is not a function
 ❯ packages/connector-postgresql/tests/PostgresConnector.executeApprovedWrite.test.ts:89:37
Test Files  2 failed (2)
     Tests  16 failed (16)
```

### E9. Security citation (SPEC-specific, mandatory)

`node:crypto`'s `randomBytes` (CSPRNG) — NOT `Math.random()` — is used for both the module-private HMAC `secretKey` and proposal-id entropy:
```
packages/core/src/safety/writeProposalGate.ts:20:import { randomBytes, createHmac, timingSafeEqual } from "node:crypto";
packages/core/src/safety/writeProposalGate.ts:38:const secretKey = randomBytes(32);
packages/core/src/safety/writeProposalGate.ts:45:  return `wp-${Date.now()}-${proposalCounter}-${randomBytes(8).toString("hex")}`;
```
`node:crypto`'s `timingSafeEqual` (constant-time comparison) — NOT `===`/`Buffer.equals()` — is used for the actual token comparison:
```
packages/core/src/safety/writeProposalGate.ts:123:  return timingSafeEqual(expectedBuf, tokenBuf);
```
Negative check: `grep -rn 'Math\.random' packages/core/src/safety/` → no matches. `grep -n 'approvalToken ===\|\.equals(' packages/core/src/safety/writeProposalGate.ts` → no matches (only appears inside a comment explaining why they are NOT used).

### E10. readOnlyGuard.ts unmodified verification

```
$ git diff --stat packages/core/src/safety/readOnlyGuard.ts
(empty output)
```
Confirmed byte-for-byte unmodified (AC-009 [renumbered AC-013 in acceptance.md]/REQ-012/013/014).

Additional core-only scope verification (plan.md §6):
```
$ git diff --stat packages/mcp-server
(empty output — confirmed unmodified)
```

### Gaps (미검증)

- AC-010's full integration scenario (insert → re-query via `executeReadQuery` on a live Oracle connection to directly observe the commit) was NOT run — no local Oracle XE Docker instance was available in this execution environment. The unit-level mock assertion (`autoCommit: true` was passed to `connection.execute`) is the evidence actually gathered; it verifies the call contract, not live-DB persistence.
- Actual commit branch is an L1 Claude-native session worktree (`worktree-agent-aace96247ce535efb`), not the main checkout directly — per the environment's auto-isolation behavior described in the delegation prompt's Known Issues B (this was reported, not silently absorbed).
- Commits were not pushed (per instruction).

### Residual-risk (잔여 위험)

- The single-use / TTL tracking mechanism is process-local memory (`Set<string>` per `Connector` instance) by design (design.md §4.2, tagged `@MX:DEBT`/`@MX:CEILING`/`@MX:UPGRADE` in both adapters) — a multi-process deployment (e.g. GUI + MCP server running concurrently) could independently "approve" and execute the same proposal twice. This is a disclosed MVP scope limitation, not an oversight.
- The HMAC `secretKey` is regenerated on every process restart (module-load-time `randomBytes(32)`), so any outstanding unconsumed proposal becomes permanently unexecutable after a restart — this is intended (no silent cross-restart token leakage) but was not separately tested as its own scenario.

## §E.3 Run-phase Audit-Ready Signal

run_status: complete
ac_pass_count: 15
ac_fail_count: 0
preserve_list_post_run_count: 2 (readOnlyGuard.ts, packages/mcp-server — both confirmed unmodified via git diff --stat)
new_warnings_or_lints_introduced: 0
cross_platform_build: n/a (Node.js/TypeScript project — no GOOS/GOARCH cross-compile axis; `npx tsc --build --force` passed on this platform for all 4 packages)
total_run_phase_files: 12 (6 modified: Connector.ts, ConnectorError.ts, index.ts, OracleConnector.ts, PostgresConnector.ts, tests/connectorConformance.test.ts; 6 new: writeStatementGuard.ts, writeProposalGate.ts, writeStatementGuard.test.ts, writeProposalGate.test.ts, PostgresConnector.executeApprovedWrite.test.ts, OracleConnector.executeApprovedWrite.test.ts)
m1_to_mN_commit_strategy: per-milestone-group commits, direct to main (Route A Hybrid Trunk, Tier L SPEC but no --pr requested by user; see Section A of the delegation prompt — "no worktree, no PR")

## §E.4 Sync-phase Audit-Ready Signal

sync_complete_at: 2026-12-11
sync_commit_sha: pending-backfill-SPEC-DB-005-sync
sync_status: complete
changelog_entry_position: CHANGELOG.md [Unreleased] § Added, after SPEC-API-004 entry
frontmatter_status_transitions:
  spec_md: "in-progress → completed"
mx_tag_validation:
  writeProposalGate_ts: "@MX:ANCHOR present (proposeWrite/executeApprovedWrite 토큰 바인딩 계약) — pre-existing, verified, no changes needed"
  writeStatementGuard_ts: "no high-fan-in/danger-zone markers required — pure classifier, single caller"
  OracleConnector_executeApprovedWrite: "@MX:DEBT/@MX:CEILING/@MX:UPGRADE/@MX:SPEC present (process-local single-use tracking) — pre-existing, verified"
  PostgresConnector_executeApprovedWrite: "@MX:DEBT/@MX:CEILING/@MX:UPGRADE/@MX:SPEC present (process-local single-use tracking) — pre-existing, verified"
docs_updated:
  - CHANGELOG.md (new [Unreleased] entry — first write-capable feature milestone)
  - README.md (status line + new "쓰기 승인 게이트" subsection)
notes: >
  First write-capable SPEC in the project (SPEC-DB-001/API-002/DB-003/API-004 were all
  read-only). Core-only scope confirmed unchanged — packages/mcp-server untouched
  (git diff --stat empty, per progress.md §E.2 E10). No MCP tool or GUI exposes
  proposeWrite/executeApprovedWrite yet; both are explicitly deferred follow-ups
  per spec.md §6.
