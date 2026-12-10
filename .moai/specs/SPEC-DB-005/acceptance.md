# SPEC-DB-005 인수 기준 (acceptance.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-020), `plan.md` (구현 계획), `design.md` (아키텍처 설계), `research.md` (코드베이스 리서치)
> v0.1.1: plan-auditor D1/D2 대응으로 AC-011·AC-012 신설, D3 REQ 재번호에 맞춰 전체 AC의 REQ 인용 갱신, 기존 AC-011~AC-013을 AC-013~AC-015로 재배치.
> v0.1.2: Tier M → Tier L 격상. 본 문서의 AC-001~AC-015는 변경하지 않았다 — 이 개정은 분류(Tier) 형식화이며 인수 기준 재작성이 아니다.
> v0.1.3: plan-auditor MP-2 위반 대응으로 spec.md REQ-007/REQ-010이 각각 긍정(신REQ-007/REQ-010)·부정(신REQ-018/REQ-019) 단언으로 분리되고 구REQ-018이 신REQ-020으로 이동함에 따라, 아래 AC-003·AC-004·AC-007·AC-008·AC-012의 REQ 인용을 갱신했다. AC-001~AC-015 자체(Given/When/Then 본문)는 변경하지 않았다 — 이들은 이미 Then 절에서 긍정(에러 반환)·부정(실행/제안 미발생) 양쪽을 함께 검증하고 있었으므로 재인용만 수행한다.

## 1. Given-When-Then 시나리오 (정상 경로, 최소 2개 이상)

### AC-001: 정상 propose → approve → execute — PostgreSQL DML

- **Given**: 이미 연결된 PostgreSQL `Connector`와, `UPDATE customers SET status = 'active' WHERE id = 1`과 같은 단일 DML 문이 주어졌을 때
- **When**: `proposeWrite(sql)`을 호출해 얻은 제안을, 그 제안이 반환한 `approvalToken`과 함께 동일한 `Connector`의 `executeApprovedWrite(proposal, approvalToken)`에 전달하면
- **Then**: 제안에 포획된 바로 그 SQL 문이 PostgreSQL에 실행되고, 영향받은 행 수(`rowsAffected`)가 포함된 성공 결과가 반환된다. (REQ-001, REQ-002, REQ-005)

### AC-002: 정상 propose → approve → execute — Oracle DDL

- **Given**: 이미 연결된 Oracle `Connector`와, `ALTER TABLE orders ADD (note VARCHAR2(200))`과 같은 단일 DDL 문이 주어졌을 때
- **When**: `proposeWrite(sql)`을 호출해 얻은 제안을, 올바른 `approvalToken`과 함께 `executeApprovedWrite`에 전달하면
- **Then**: DDL 문이 Oracle에 실행되고 성공 결과가 반환된다 — DML뿐 아니라 DDL도 동일한 2단계 게이트를 통과함을 확인한다. (REQ-001, REQ-002, REQ-005)

## 2. 엣지 케이스 시나리오 (Edge Cases)

### AC-003: 승인 토큰 불일치 — 실행 거부

- **Given**: 유효한 제안이 주어졌을 때
- **When**: 그 제안과 무관한(또는 틀린) 토큰 문자열로 `executeApprovedWrite(proposal, wrongToken)`을 호출하면
- **Then**: 어떤 SQL도 실행되지 않고, `reason: "approval_token_mismatch"` 구조화된 에러가 반환된다. (REQ-010, REQ-019)

### AC-004: 제안 내용 변조 후 원래 토큰으로 실행 시도 — TOCTOU 거부

- **Given**: `proposeWrite`로 생성된 제안이 주어졌을 때
- **When**: 호출자가 그 제안 객체의 `sql` 필드를 승인 당시와 다른 문장으로 바꾼 뒤, 원래의(변조 전) `approvalToken`과 함께 `executeApprovedWrite`를 호출하면
- **Then**: 재계산된 토큰이 원래 토큰과 일치하지 않아 `reason: "approval_token_mismatch"`로 거부되고, 변조된 SQL은 실행되지 않는다 — 승인 당시 보여준 SQL과 실제로 실행되는 SQL이 달라질 수 없음을 확인한다. (REQ-002, REQ-003, REQ-004, REQ-010, REQ-019; `plan.md` §2.3)

### AC-005: 만료된 제안 — 올바른 토큰이어도 거부

- **Given**: 유효 기간(TTL)이 이미 지난 제안이 주어졌을 때 (예: `proposeWrite(sql, { ttlMs: 1 })` 직후 충분히 대기)
- **When**: 그 제안의 올바른 `approvalToken`으로 `executeApprovedWrite`를 호출하면
- **Then**: 토큰이 정확함에도 `reason: "proposal_expired"` 구조화된 에러가 반환되고 SQL이 실행되지 않는다. (REQ-009)

### AC-006: 이미 실행된 제안의 재사용(replay) — 두 번째 호출 거부

- **Given**: 이미 한 번 성공적으로 `executeApprovedWrite`가 수행된 제안이 주어졌을 때
- **When**: 동일한 제안과 동일한 올바른 토큰으로 `executeApprovedWrite`를 다시 호출하면
- **Then**: 두 번째 호출은 `reason: "proposal_already_consumed"`로 거부되고, SQL이 다시 실행되지 않는다(원래 쓰기의 효과가 중복으로 반복되지 않음). (REQ-006, REQ-011)

### AC-007: SQL이 아닌 SELECT 문을 `proposeWrite`에 전달 — 쓰기 제안 생성 거부

- **Given**: `SELECT * FROM customers`와 같은 조회 문이 주어졌을 때
- **When**: `proposeWrite(sql)`을 호출하면
- **Then**: 쓰기 제안이 생성되지 않고 `reason: "not_a_write_statement"` 구조화된 에러가 즉시 반환된다 — 조회는 기존 `executeReadQuery` 경로를 사용해야 함을 강제한다. (REQ-007, REQ-018)

### AC-008: 스택된(stacked) 다중 문장을 `proposeWrite`에 전달 — 거부

- **Given**: `DELETE FROM logs; DROP TABLE logs`처럼 세미콜론으로 두 개 이상의 문장이 이어진 입력이 주어졌을 때
- **When**: `proposeWrite(sql)`을 호출하면
- **Then**: 쓰기 제안이 생성되지 않고 `reason: "not_a_write_statement"` 에러가 반환된다 — 하나의 승인으로 여러 문장이 실행되는 경로가 존재하지 않음을 확인한다. (REQ-007, REQ-016, REQ-018)

### AC-009: 연결되지 않은 Connector에 실행 시도

- **Given**: `connect()`가 호출되지 않은(또는 `disconnect()` 이후의) `Connector` 인스턴스와 유효한 제안이 주어졌을 때
- **When**: `executeApprovedWrite(proposal, approvalToken)`을 호출하면
- **Then**: 처리되지 않은 예외 없이 `reason: "not_connected"` 구조화된 에러가 반환된다. (REQ-012)

### AC-010: Oracle 커밋 내구성 — 실행 성공이 실제로 영속됨

- **Given**: Oracle `Connector`에 대한 `INSERT` 문의 정상 propose/approve/execute가 수행되어 성공 결과를 받은 상황이 주어졌을 때
- **When**: 같은 연결(또는 새 연결)로 해당 테이블을 `executeReadQuery`로 다시 조회하면
- **Then**: 방금 삽입된 행이 조회 결과에 나타난다 — `executeApprovedWrite`의 성공 응답이 실제 커밋을 의미함을 확인하며(`node-oracledb`의 `autoCommit` 기본값 `false`로 인한 조용한 미반영이 없음을 검증한다). (REQ-005; `plan.md` §2.5)

### AC-011: `proposeWrite`를 옵션 없이 호출 — 시스템 기본 TTL 적용 (D1)

- **Given**: 이미 연결 여부와 무관하게 평가 가능한 단일 DML 문(예: `UPDATE customers SET status = 'active' WHERE id = 1`)이 주어졌을 때
- **When**: 만료 옵션을 전혀 지정하지 않고 `proposeWrite(sql)`을 호출하면 (두 번째 인자 `options`를 생략)
- **Then**: 반환된 제안의 `expiresAt`이 시스템 기본 TTL(system-default bounded expiry)을 반영한 시각으로 설정되어 있다 — 즉 `expiresAt`은 현재 시각보다 미래이면서, 시스템이 정의한 기본 TTL 상수(예: `DEFAULT_TTL_MS`)만큼 호출 시각으로부터 떨어진 시각과 일치한다(허용 오차 범위 내). 명시적 옵션을 주지 않았다는 사실 하나만으로 "만료되지 않는 제안" 또는 "즉시 만료되는 제안"이 생성되지 않음을 확인한다. (REQ-008)

### AC-012: 명시적 TTL이 시스템 최대값 초과 — 시스템 상한으로 clamp (D2)

- **Given**: 시스템이 허용하는 최대 TTL 상한(예: `MAX_TTL_MS`)이 정의되어 있고, 단일 DML 문과 그 상한을 초과하는 `ttlMs` 값(예: `MAX_TTL_MS + 1000`)이 주어졌을 때
- **When**: `proposeWrite(sql, { ttlMs: <상한을 초과하는 값> })`을 호출하면
- **Then**: 반환된 제안의 `expiresAt`은 호출자가 전달한 값 그대로(`생성 시각 + ttlMs`)가 아니라, 시스템 최대 상한으로 clamp된 시각으로 설정된다 — 즉 `expiresAt`은 `생성 시각 + MAX_TTL_MS`를 초과하지 않는다. 호출자가 더 긴 만료를 요청해도 시스템 상한이 그대로 관철됨을 확인하며, 상한 이하의 명시적 `ttlMs`(예: `MAX_TTL_MS - 1000`)는 요청값 그대로 반영됨을 대조 확인한다. (REQ-020)

## 3. 금지 요구사항 검증 (Unwanted Requirements Verification)

### AC-013: `executeReadQuery`의 read-only 경계가 변경되지 않음 — 회귀 검증

- **Given**: `SPEC-DB-001`이 확립한 `isReadOnlyQuery`/`assertReadOnlyQuery`(`readOnlyGuard.ts`)와, 그 경계를 위반하는 DDL/DML 문이 주어졌을 때
- **When**: 기존 `executeReadQuery(sql)`을 그 문장으로 호출하면
- **Then**: 본 SPEC 구현 이전과 동일하게 `reason: "read_only_violation"`으로 거부된다 — `git diff --stat packages/core/src/safety/readOnlyGuard.ts`가 빈 결과를 반환함으로써 해당 파일이 한 줄도 수정되지 않았음을 확인한다. (REQ-013, REQ-014)

### AC-014: 자동 실행 경로가 존재하지 않음 — 단일 호출 쓰기 API 부재 검증

- **Given**: `packages/core`의 공개 export 목록이 주어졌을 때
- **When**: SQL 문자열 하나만을 입력으로 받아 즉시 DDL/DML을 실행하는(승인 단계 없이) 단일 함수나 메서드가 존재하는지 코드 리뷰로 확인하면
- **Then**: 그러한 함수/메서드는 존재하지 않는다 — DDL/DML 실행에 도달하는 유일한 경로는 `proposeWrite` 결과를 `executeApprovedWrite`에 전달하는 것뿐임을 확인한다. (REQ-003, REQ-004, REQ-015, REQ-016)

### AC-015: 롤백/undo 메커니즘이 구현되지 않음 — 코드 리뷰 검증

- **Given**: 본 SPEC으로 추가된 모든 코드(`writeStatementGuard.ts`, `writeProposalGate.ts`, 각 adapter의 `executeApprovedWrite`)가 주어졌을 때
- **When**: 트랜잭션 롤백을 안전장치로 사용하는 코드, 실행 후 되돌리기(undo)를 수행하는 코드, 백업 기반 복구 코드가 존재하는지 코드 리뷰로 확인하면
- **Then**: 그러한 코드는 존재하지 않는다 — 유일한 안전장치는 승인-후-실행(실행 전 토큰·만료·소비 여부 검증)이며, 실행 후 되돌리는 메커니즘은 이 SPEC에 포함되지 않았음을 확인한다. (REQ-017)

## 4. 품질 게이트 기준 (Quality Gate Criteria)

- 테스트 커버리지: 85% 이상 (TRUST 5 Tested 기준)
- Lint: ESLint/TypeScript strict 모드에서 경고 0건
- 타입 체크: TypeScript strict 모드 타입 에러 0건
- 재사용 검증: `packages/core/src/connector/Connector.ts`의 `Connector`/`ConnectorError` 기존 타입이 재정의 없이 확장되어 사용됨을 코드 리뷰로 확인
- `readOnlyGuard.ts` 무변경 검증: `git diff --stat packages/core/src/safety/readOnlyGuard.ts`가 빈 결과 (AC-013)
- `packages/mcp-server` 무변경 검증: `git diff --stat packages/mcp-server`가 빈 결과 (core-only 범위 결정, `plan.md` §6)
- 통합 테스트: 로컬 PostgreSQL + Oracle XE Docker 환경에서 AC-001~AC-015 전체 통과

## 5. Definition of Done

- [ ] `WriteProposal` / `WriteExecutionResult` / `ExecuteWriteOutcome` 타입이 `packages/core/src/connector/Connector.ts`에 추가됨
- [ ] `ConnectorErrorReason`에 `not_a_write_statement` / `proposal_expired` / `proposal_already_consumed` / `approval_token_mismatch`가 추가됨
- [ ] `isWriteStatement`/`assertWriteStatement`가 `writeStatementGuard.ts`에 구현되고 AC-007, AC-008 통과
- [ ] `proposeWrite`가 HMAC 기반 내용-바인딩 토큰과 함께 구현되고 AC-001, AC-002 통과
- [ ] 제안 내용 변조가 토큰 불일치로 거부되며 AC-004 통과
- [ ] 만료 검증이 구현되고 AC-005 통과
- [ ] 단일 사용(재사용 거부) 검증이 구현되고 AC-006 통과
- [ ] `PostgresConnector.executeApprovedWrite`와 `OracleConnector.executeApprovedWrite`가 구현되고 AC-001, AC-002, AC-009 통과
- [ ] Oracle 명시적 `autoCommit: true` 처리가 구현되고 AC-010(커밋 내구성) 통과
- [ ] `proposeWrite`가 옵션 없이 호출될 때 시스템 기본 TTL이 적용되며 AC-011 통과 (D1)
- [ ] 명시적 `ttlMs`가 시스템 상한을 초과하면 clamp되며 AC-012 통과 (D2)
- [ ] `readOnlyGuard.ts`가 한 줄도 수정되지 않았으며 AC-013 통과
- [ ] 승인 없는 단일 호출 쓰기 경로가 존재하지 않으며 AC-014 통과
- [ ] 롤백/undo 코드가 존재하지 않으며 AC-015 통과
- [ ] 단위/통합 테스트 커버리지 85% 이상
- [ ] 본 SPEC의 Out of Scope 항목(MCP 노출, GUI 승인 다이얼로그, 롤백/undo, 배치/cross-engine 쓰기, RBAC, NL→쓰기 SQL 생성)이 구현에 포함되지 않았음을 코드 리뷰로 확인
- [ ] `packages/mcp-server`에 대한 수정이 없음을 `git diff --stat`으로 확인 (core-only 범위 결정, `plan.md` §6)
