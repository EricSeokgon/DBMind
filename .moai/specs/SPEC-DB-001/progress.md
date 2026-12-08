# SPEC-DB-001 Progress

SPEC-ID: SPEC-DB-001
Phase: run (in-progress)
Depends on: (none)

## §E.1 Plan-phase Audit-Ready Signal

plan_status: audit-ready
plan_complete_at: 2026-12-07
artifacts: spec.md, plan.md, acceptance.md, spec-compact.md

## §F Phase 4 Mode Selection

Input parameters: tier=M, scope≈10 files (packages/core: Connector.ts, schema IR types, credentials, safety, 2 adapters, tests), domain count=1 (TypeScript backend, single domain), file language mix=100% TypeScript, concurrency benefit=LOW (coding-heavy, M1→M9 sequential milestones with dependencies), Agent Teams prereqs=not requested.

Mode evaluation:
- direct: not selected — task is non-trivial (9 milestones, new package scaffolding)
- fanout: not selected — single domain, coding-heavy (Anthropic coding-task parallelism caveat)
- sweep: not selected — not mechanical/uniform-transform, genuinely new semantic code
- serial: selected — single-domain coding-heavy work with sequential milestone dependencies (M2/M3 depend on M1's interface; M4/M5 depend on M2/M3)

Decision: serial

Justification: SPEC-DB-001 is single-domain (TypeScript backend) coding-heavy implementation with explicit sequential dependencies between milestones (plan.md §3 M1→M9). Per Anthropic's coding-task parallelism caveat, coding-heavy work has fewer genuinely parallelizable units than research; a single manager-develop agent executing milestones sequentially (cycle_type=tdd) is the correct default.

## §E.2 Run-phase Evidence

### M1 — Connector 공통 인터페이스 + 공통 IR 타입 정의 (packages/core)

- **Status**: DONE
- **RED**: `npx vitest run packages/core/tests` before implementation existed → 3 test files failed to load (`Failed to load url ../src/connector/Connector.js ... Does the file exist?`, same for `errors/ConnectorError.js`, `schema/ir.js`). 0 tests collected.
- **GREEN**: implemented `packages/core/src/connector/Connector.ts` (Connector interface, ConnectionConfig, ConnectOutcome, QueryResult), `packages/core/src/schema/ir.ts` (SchemaIR, TableIR, ColumnIR, PrimaryKeyIR, ForeignKeyIR, IndexIR, createEmptySchemaIR), `packages/core/src/errors/ConnectorError.ts` (ConnectorError, createConnectorError, isConnectorError), `packages/core/src/index.ts` (barrel export). Re-ran → `npx vitest run packages/core/tests` → 3 test files passed, 9 tests passed.
- **Typecheck**: `npx tsc -b` inside `packages/core` → exit 0.
- **MX tags**: `@MX:ANCHOR` added to `Connector` interface (`Connector.ts`) and `SchemaIR` (`ir.ts`) — both are expected fan_in >= 3 (PostgresConnector, OracleConnector, + SPEC-API-002 downstream consumption), each with `@MX:REASON` + `@MX:SPEC` sub-lines per plan.md §2.1/§2.2.
- Monorepo scaffolding established: root `package.json` (npm workspaces: `packages/*`), `tsconfig.base.json` (strict mode, ES2022/NodeNext), per-package `tsconfig.json` with project references, `vitest.config.ts` (root). Test runner = **vitest** (chosen per plan.md's "not specified in plan.md, use simplest TS-native runner" guidance — documented here per Section B instruction).
- Package naming: `@dbmind/core`, `@dbmind/connector-postgresql`, `@dbmind/connector-oracle` (per `product.md` project name "DBMind").
- Driver naming clarification: plan.md refers to "node-oracledb" (the upstream project name); the actual npm package to install is **`oracledb`** (verified via `npm view oracledb` — official Oracle-maintained package, homepage `oracle.github.io/node-oracledb`). Pinned `oracledb@^6.6.0`, `pg@^8.13.1`, `@types/pg@^8.11.10`.

### M2 — PostgreSQL adapter connect/disconnect (packages/connector-postgresql)

- **Status**: DONE
- **RED**: `npx vitest run packages/connector-postgresql/tests` before `PostgresConnector.ts` existed → `Failed to load url ../src/PostgresConnector.js ... Does the file exist?`, 0 tests collected.
- **GREEN**: implemented `PostgresConnector` (connect/disconnect over `pg.Pool`, mocked in tests via `vi.mock("pg")`) + `errorMapping.ts` (`mapPgError`: SQLSTATE 28P01/28000 → `auth_failed`, ECONNREFUSED/ENOTFOUND/EHOSTUNREACH → `unreachable`, ETIMEDOUT/timeout-message → `timeout`, else → `unknown`). Re-ran → 6/6 tests passed (connect success, auth_failed, unreachable, no-unhandled-exception, disconnect-closes-pool, disconnect-no-op-when-unconnected).
- **Typecheck**: `npx tsc -b` inside `packages/connector-postgresql` → exit 0.
- `introspectSchema` / `executeReadQuery` stubbed with `@MX:TODO` (resolved in M4/M5) — required by the `Connector` interface contract but not yet behaviorally implemented; each stub currently returns a structured `not_connected` / `unknown` error rather than the real feature, so the interface compiles and `connect`/`disconnect` are fully testable in isolation.
- No real PostgreSQL server available in this environment (Docker daemon not running — `docker ps` → `dial unix /var/run/docker.sock: connect: no such file or directory`). AC-001/AC-005/AC-006 verified against mocks; a live-server integration pass is a **Residual-risk**, not skipped silently (see final report).

### M3 — Oracle adapter connect/disconnect (packages/connector-oracle, Thin mode)

- **Status**: DONE
- **RED**: `npx vitest run packages/connector-oracle/tests` before `OracleConnector.ts` existed → `Failed to load url ../src/OracleConnector.js ... Does the file exist?`, 0 tests collected.
- **GREEN**: implemented `OracleConnector` (connect/disconnect over `oracledb.getConnection()`, mocked in tests via `vi.mock("oracledb")`, easy-connect `connectString` built as `host:port/database`) + `errorMapping.ts` (`mapOracleError`: ORA-01017/01015 → `auth_failed`, ORA-12541/12154 → `unreachable`, ORA-12170/12535/timeout-message → `timeout`, else → `unknown`). Re-ran → 7/7 tests passed (connect success, connectString construction, auth_failed, unreachable, no-unhandled-exception, disconnect-closes-connection, disconnect-no-op-when-unconnected).
- **Thin mode**: adapter never calls `oracledb.initOracleClient()`, so it stays in the default pure-JS Thin mode (no Oracle Instant Client dependency), per plan.md §4.
- **Driver naming clarification (carried from M2)**: plan.md's "node-oracledb" is the upstream project name; npm package is `oracledb`. Added `@types/oracledb@^6.5.2` devDependency (the `oracledb` package itself ships no bundled `.d.ts`).
- **Typecheck**: `npx tsc -b` inside `packages/connector-oracle` → exit 0 (after adding `@types/oracledb`).
- `introspectSchema` / `executeReadQuery` stubbed with `@MX:TODO` (resolved in M4/M5), mirroring M2's PostgresConnector pattern.
- No real Oracle server available in this environment (same Docker-daemon-down constraint as M2). AC-002/AC-005/AC-006 verified against mocks; a live Oracle XE integration pass is a **Residual-risk** (see final report).
- Cumulative suite after M3: `npx vitest run` → **5 test files, 22 tests, all passed**.

### M4 — introspectSchema (both engines → common IR) (AC-003, REQ-002, REQ-005)

- **Status**: DONE
- **RED**: wrote `schemaMapping.test.ts` for each package (mapping-function tests) before `schemaMapping.ts` existed → module-load failure, 0 tests; then wrote `introspectSchema` wiring tests in each `*Connector.test.ts` before the real method was implemented (stub still active) → the new "issues 4 metadata queries" assertion failed (`expected "spy" to be called 4 times, but got 0 times`), confirming RED against the stub.
- **GREEN — PostgreSQL**: `packages/connector-postgresql/src/schemaMapping.ts` (`mapPgNativeType`, `buildPostgresSchemaIR` — groups 4 `information_schema`/`pg_catalog` row sets by `(table_schema, table_name)`); `PostgresConnector.introspectSchema()` now issues 4 `pool.query()` calls (columns / primary keys / foreign keys / indexes) and maps the result via `buildPostgresSchemaIR`. 24 + 9 = 33 tests passing in the package.
- **GREEN — Oracle**: `packages/connector-oracle/src/schemaMapping.ts` (`mapOracleNativeType` — NUMBER disambiguated by `DATA_SCALE` (0→integer, else→float); Oracle `DATE` mapped to `timestamp` since it carries a time component, a documented deliberate decision — `buildOracleSchemaIR` groups 4 `ALL_*` data-dictionary row sets by `(owner, table_name)`); `OracleConnector.introspectSchema()` issues 4 `connection.execute()` calls against `ALL_TAB_COLUMNS` / `ALL_CONSTRAINTS`+`ALL_CONS_COLUMNS` (PK, FK via self-join on `r_constraint_name`) / `ALL_IND_COLUMNS`+`ALL_INDEXES`, with an uppercase-raw-row → lowercase-IR-row transform layer (`toColumnRow`/`toPrimaryKeyRow`/`toForeignKeyRow`/`toIndexRow`) reflecting Oracle's default uppercase unquoted-identifier return shape. 21 + 10 = 31 tests passing in the package.
- **Lossless dual representation** (plan.md §2.1): every `ColumnIR` carries both `neutralType` (engine-neutral classification) AND `nativeType` (raw native type string) — verified by assertions in both `schemaMapping.test.ts` suites (e.g. `nativeType: "int4"` alongside `neutralType: "integer"`).
- **Engine-neutral shape invariant**: a table with no PK/FK/index rows gets `primaryKey: null`, `foreignKeys: []`, `indexes: []` (never `undefined`) — asserted explicitly in both packages' `schemaMapping.test.ts`.
- **Typecheck**: `npx tsc -b` → exit 0 in `packages/core`, `packages/connector-postgresql`, `packages/connector-oracle`.
- Cumulative suite after M4: `npx vitest run` → **7 test files, 73 tests, all passed**.
- Residual-risk carried forward from M2/M3 (no live DB in this environment): the 4-query SQL text itself (`information_schema`/`pg_catalog` for PG, `ALL_*` data-dictionary views for Oracle) has NOT been executed against a real server — only the row→IR mapping logic and the call-count/wiring are verified. A live-database integration pass remains a gap (see final report).

### M5 — executeReadQuery + read-only 경계 검증 (AC-004, AC-007, REQ-006, REQ-009)

- **Status**: DONE
- **RED**: `packages/core/tests/readOnlyGuard.test.ts` before `readOnlyGuard.ts` existed → module-load failure, 0 tests. Then `executeReadQuery` wiring tests in both `*Connector.test.ts` before the real method existed (stub still active) → 2 assertion failures each (`isConnectorError(outcome)` expected false got true; `reason` expected `read_only_violation` got `unknown`), confirming RED against the M2/M3 stubs.
- **GREEN — shared safety module**: `packages/core/src/safety/readOnlyGuard.ts` (`isReadOnlyQuery`, `assertReadOnlyQuery`, `ReadOnlyViolationError`) — whitelist-based per plan.md §5 risk mitigation: strips SQL comments first (prevents hiding DDL/DML behind `/* ... */` or `--`), rejects stacked statements (`;`-separated multiple non-empty segments), requires the single remaining statement to start with `SELECT` or `WITH...SELECT`, and defense-in-depth rejects a forbidden-keyword list (INSERT/UPDATE/DELETE/DROP/ALTER/CREATE/TRUNCATE/GRANT/REVOKE/MERGE/REPLACE/EXEC/EXECUTE/CALL/LOCK/VACUUM/COPY) anywhere in the body. 18 tests passing (valid SELECT/CTE accepted, every DDL/DML keyword rejected, stacked-statement rejected, comment-hidden DDL rejected, empty input rejected, non-whitelisted keyword like EXPLAIN rejected).
- **GREEN — both connectors' executeReadQuery**: both call `assertReadOnlyQuery(sql)` BEFORE touching the driver (verified by `expect(mockQuery/mockExecute).not.toHaveBeenCalled()` on the DDL/DML-rejection test — the read-only boundary rejects before any driver call per AC-007's "쿼리가 실행되지 않고" requirement); on violation, catch `ReadOnlyViolationError` and return `{status:"error", reason:"read_only_violation"}` (never throw to the caller, satisfying REQ-007's "구조화된 에러 상태" requirement even for this failure mode); on a passing query, route to the driver and normalize `pg`'s `{fields,rows}` / `oracledb`'s `{metaData,rows}` shapes into the common `{columns, rows}` `QueryResult`. 13 (pg) + 14 (oracle) = 27 tests passing.
- **Typecheck**: `npx tsc -b` → exit 0 in all 3 packages.
- Cumulative suite after M5: `npx vitest run` → **8 test files, 99 tests, all passed**.
- All 4 `Connector` methods are now fully implemented in both adapters (no remaining `@MX:TODO` stubs for `introspectSchema`/`executeReadQuery`).
- **Residual-risk (AC-007 defense-in-depth)**: plan.md §5 also names a driver-level read-only session/transaction option as a complementary layer to the application-level whitelist implemented here; that driver-level layer is NOT implemented in this SPEC (out of scope per spec.md §6 — write-safety flows are a separate future SPEC) and remains a documented hardening opportunity, not a gap in THIS SPEC's required scope.

### M6 — 구조화된 연결 에러 상태 처리 보강 (AC-005, AC-006, REQ-007)

- **Status**: DONE
- **Note**: the core structured-error-on-failure behavior (auth_failed / unreachable / structured-not-exception) was already implemented and tested as an unavoidable part of M2/M3 (connect() cannot distinguish "wrong password" from "success" without the full `ConnectorErrorReason` classification existing). M6 closes the two genuine gaps that remained: (1) Oracle's `connect()` never honored `connectTimeoutMs` (parity gap vs PostgreSQL), and (2) no standalone unit tests existed for `mapPgError`/`mapOracleError` as pure functions (only indirectly via `connect()` scenarios).
- **RED**: updated the existing "connectString" test to assert a `?connect_timeout=5` suffix (default) + added a new custom-timeout test (`connectTimeoutMs: 12000` → `?connect_timeout=12`) — both failed against the M3 implementation (`received connectString: "localhost:1521/ORCLPDB1"`, no suffix), confirming RED for the genuinely new behavior.
- **GREEN**: `OracleConnector`'s `buildConnectString()` now appends `?connect_timeout=<ceil(connectTimeoutMs/1000)>` to the Easy Connect string (default 5000ms → 5s), giving Oracle the same bounded-timeout guarantee PostgreSQL already had via `connectionTimeoutMillis` (REQ-003/REQ-004 parity).
- Added standalone `errorMapping.test.ts` in both packages testing `mapPgError`/`mapOracleError` directly as pure functions — covers auth_failed / unreachable / timeout / unknown classification plus the "never throws, even for a non-Error value" invariant. These pass immediately (the classification logic was already correct from M2/M3) and close a coverage gap rather than drive new production code — recorded transparently rather than claimed as a RED-GREEN cycle.
- **Typecheck**: `npx tsc -b` → exit 0 in all 3 packages.
- Cumulative suite after M6: `npx vitest run` → **10 test files, 110 tests, all passed**.

### M7 — CredentialStore 추상화 + 환경변수 기본 구현 (AC-008, REQ-008)

- **Status**: DONE
- **RED**: `packages/core/tests/EnvCredentialStore.test.ts` before `EnvCredentialStore.ts` existed → `Failed to load url ../src/credentials/EnvCredentialStore.js ... Does the file exist?`, 0 tests collected.
- **GREEN**: `packages/core/src/credentials/CredentialStore.ts` (the pluggable `CredentialStore` interface, per plan.md §2.3's "두 방식을 모두 지원하되 기본값은 환경변수... `CredentialStore`라는 추상 인터페이스로 분리" decision — MVP ships exactly ONE implementation, the interface itself satisfies the "pluggable, replaceable later" requirement without requiring a second implementation now); `packages/core/src/credentials/EnvCredentialStore.ts` (reads `<PREFIX>_{HOST,PORT,USER,PASSWORD,DATABASE}` + optional `<PREFIX>_CONNECT_TIMEOUT_MS`, rejects with a named-missing-vars message when incomplete, rejects when PORT is non-numeric). 4 tests passing.
- **AC-008 verification tooling**: `packages/core/tests/noPlaintextCredentials.test.ts` — a repo-hygiene scan (git-ls-files-driven), not a strict RED-GREEN behavioral unit (there is no "wrong" starting state to redden against — recorded transparently, same disclosure pattern as M6's errorMapping coverage tests): (1) confirms no real `.env` secrets file is tracked by git, (2) confirms no production source file (under each package's `src/`) contains a hardcoded real-looking secret literal (AWS key pattern / PEM private-key header / a literal string assigned to a password-shaped field, as opposed to a variable reference like `password: config.password`). Both checks pass against the current tree. 2 tests passing.
- **Typecheck**: `npx tsc -b` → exit 0 in `packages/core`.
- Cumulative suite after M7: `npx vitest run` → **12 test files, 116 tests, all passed**.

### M8 — 드라이버 레벨 커넥션 풀링 재사용 (Optional, Low priority, AC-009)

- **Status**: DONE (PostgreSQL) / DEFERRED (Oracle — documented, non-blocking per AC-009's own text)
- **PostgreSQL**: `pg.Pool` already provides driver-level pooling natively — `PostgresConnector` has used `new Pool(...)` + `pool.query()` since M2, and `pool.query()` internally acquires/releases a client from the pool per call rather than opening a new raw connection each time. Added a test (`PostgresConnector connection pooling reuse (M8, Optional, AC-009)`) that makes this explicit and measurable: after one `connect()`, 3 `executeReadQuery()` calls result in exactly 1 `Pool` construction and exactly 1 `pool.connect()` connectivity-check acquire (the one in `connect()` itself), while all 3 queries route through the same pool's `query()` method. This test passes immediately — it demonstrates already-correct behavior rather than driving new production code (same disclosure pattern as M6/M7's verification-tooling additions). 1 test passing.
- **Oracle — explicitly deferred**: `OracleConnector` currently uses a single non-pooled `oracledb.getConnection()` (reused across subsequent `introspectSchema`/`executeReadQuery` calls on the SAME connector instance — no reconnect per call, but not a true multi-connection pool via `oracledb.createPool()`). Upgrading to `oracledb.createPool()` would require reworking the connection-acquisition flow in `introspectSchema`/`executeReadQuery` (acquire-from-pool / release-to-pool per call instead of a single long-lived connection) across M2-M6's already-complete, fully-tested implementation. Given AC-009 is explicitly "SHOULD 수준 — 미충족 시 블로커 아님" (non-blocking if unmet) and Priority Low/Optional per plan.md §3, this SPEC defers the Oracle-side upgrade rather than risk regressing M2-M6's tested Oracle adapter for an optional, non-blocking nice-to-have. Recorded as a Residual-risk / future-hardening item, not a gap in required scope.
- **Typecheck**: `npx tsc -b` → exit 0 in `packages/connector-postgresql`.
- Cumulative suite after M8: `npx vitest run` → **12 test files, 117 tests, all passed**.

## §E.3 Run-phase Audit-Ready Signal

_<pending — updated after all milestones complete>_

## §E.4 Sync-phase Audit-Ready Signal

_<pending sync-phase>_

## §H Execution Environment Note

Claude Code's native subagent isolation (`Agent(isolation: "worktree")`) materialized this manager-develop invocation inside an L1 ephemeral worktree (`.claude/worktrees/agent-aafdd576c503ebbcb/`, branch `worktree-agent-aafdd576c503ebbcb`), even though the SPEC's Route A policy (Hybrid Trunk main-direct, Tier M) specifies "no worktree, no PR" for the SPEC's branching strategy. This is the runtime-autonomous L1 isolation behavior documented in `worktree-integration.md` and is orthogonal to the SPEC's Route A git-workflow choice.

All milestone commits in this run are therefore committed on the `worktree-agent-aafdd576c503ebbcb` branch, which is based at the same HEAD as `main` (`ff532f0`) at worktree-creation time. No divergent commits exist on `main` since. Per `main-checkout-branch-guard.md`, a subagent should not perform branch-state-changing operations (`git merge`, `git switch`) on the primary checkout, so this agent does NOT attempt to merge its worktree branch into `main` itself. **Recommended follow-up**: the orchestrator (or a human) should fast-forward-merge `worktree-agent-aafdd576c503ebbcb` into `main` in the primary checkout (`git -C /home/sklee/moai/DBNavi merge worktree-agent-aafdd576c503ebbcb`), since `main` has not diverged and a fast-forward is possible. No remote is configured, so no push is attempted at any point.
