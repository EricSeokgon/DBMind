# SPEC-DB-003 인수 기준 (acceptance.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-015), `plan.md` (구현 계획)

## 1. Given-When-Then 시나리오 (정상 경로, 최소 2개 이상)

### AC-001: 정상 inner join 병합

- **Given**: 이미 연결된 PostgreSQL `Connector`와 Oracle `Connector`, 각각에 대한 네이티브 SQL 하위 질의, 그리고 호환되는(같은 numeric family) join key 타입이 주어졌을 때
- **When**: `executeCrossEngineQuery([subqueryA, subqueryB], { type: "inner" })`가 호출되면
- **Then**: 두 하위 질의가 동시에 실행되고, 두 결과 모두에 존재하는 join key 값을 가진 행만 좌/우 컬럼이 네임스페이스로 구분된 병합 행으로 반환된다. (REQ-001, REQ-002, REQ-003, REQ-004)

### AC-002: left join — 우측 미매칭 행 null 처리

- **Given**: 좌측 하위 질의 결과 중 일부 행의 join key 값이 우측 하위 질의 결과에 존재하지 않는 상황이 주어졌을 때
- **When**: `executeCrossEngineQuery([subqueryA, subqueryB], { type: "left" })`가 호출되면
- **Then**: 좌측의 모든 행이 결과에 포함되며, 매칭되지 않은 행의 우측 네임스페이스 컬럼 값은 전부 `null`이다. (REQ-005)

### AC-003: 한쪽 엔진 하위 질의 실패 — partial failure 명시적 보고

- **Given**: 좌측 하위 질의는 정상 실행되지만, 우측 커넥터의 `executeReadQuery`가 구조화된 `ConnectorError`(예: `unreachable`)를 반환하는 상황이 주어졌을 때
- **When**: `executeCrossEngineQuery`가 호출되면
- **Then**: 병합이 수행되지 않고, 어느 쪽(우측)이 실패했는지와 해당 `ConnectorError`를 포함한 구조화된 cross-engine 에러(`reason: "subquery_failed"`)가 반환된다 — 좌측의 성공한 결과만 조용히 반환되지 않는다. (REQ-007, REQ-008)

## 2. 엣지 케이스 시나리오 (Edge Cases)

### AC-004: join-key 타입 family 불일치 — 실행 전 거부

- **Given**: 좌측 join key 컬럼의 `neutralType`이 `integer`(numeric family)이고 우측 join key 컬럼의 `neutralType`이 `string`(textual family)인, 서로 다른 family에 속하는 상황이 주어졌을 때
- **When**: coercion directive 없이 `executeCrossEngineQuery`가 호출되면
- **Then**: 두 하위 질의 중 어느 것도 실행되지 않고, `reason: "incompatible_join_key_types"` 구조화된 에러가 즉시 반환된다. (REQ-009, REQ-010)

### AC-005: 명시적 coercion으로 타입 불일치 우회

- **Given**: AC-004와 동일한 타입 family 불일치 상황이 주어졌을 때
- **When**: 호출자가 명시적 coercion directive(`{ coerce: "toString" }`)를 지정하여 `executeCrossEngineQuery`를 호출하면
- **Then**: 호환성 거부가 우회되고, 두 하위 질의가 실행되며, coercion-normalized 값 비교(양쪽 모두 문자열로 정규화)를 사용해 병합이 수행된다. (REQ-012)

### AC-006: 같은 family, 다른 드라이버 표현 — 값 정규화로 매칭

- **Given**: 양쪽 join key 컬럼이 모두 numeric family(`integer`)이지만, 한쪽 드라이버(Oracle Thin mode)가 값을 문자열(`"42"`)로 반환하고 다른 쪽(PostgreSQL)이 숫자(`42`)로 반환하는 상황이 주어졌을 때
- **When**: `executeCrossEngineQuery`가 호출되면
- **Then**: family별 값 정규화(`Number()` 변환)를 거쳐 두 값이 동일한 것으로 판정되고, 해당 행이 inner join 결과에 포함된다. (REQ-006)

### AC-007: inner join에서 매칭되는 행이 전혀 없는 경우 — 에러가 아닌 빈 결과

- **Given**: 좌측과 우측 하위 질의가 모두 성공적으로 실행되었으나, 양쪽의 join key 값 집합이 전혀 교차하지 않는 상황이 주어졌을 때
- **When**: `executeCrossEngineQuery([subqueryA, subqueryB], { type: "inner" })`가 호출되면
- **Then**: 에러가 아니라 행이 0개인 well-formed `CrossEngineQueryResult`(빈 `rows` 배열, 정의된 `columns` 목록)가 반환된다. (REQ-004 — "매칭되는 행이 없다"는 유효한 결과이며 실패가 아님)

### AC-008: per-engine 진단 정보(보조 기능)

- **Given**: 호출자가 진단 정보 포함을 요청한 상황이 주어졌을 때
- **When**: `executeCrossEngineQuery`가 호출되어 성공적으로 병합을 완료하면
- **Then**: 반환된 결과에 병합 이전 각 하위 질의가 독립적으로 기여한 행 수(per-engine row count)가 포함된다. (REQ-011, 보조 기능 — 미충족 시 블로커 아님)

## 3. 금지 요구사항 검증 (Unwanted Requirements Verification)

### AC-009: 자연어 입력이 SQL 변환 없이 그대로 전달됨 — NL 입력 비처리 검증

- **Given**: 호출자가 `subquery` 필드에 자연어 문자열(예: "고객 목록을 보여줘")을 그대로 전달하는 상황이 주어졌을 때
- **When**: `executeCrossEngineQuery`가 호출되면
- **Then**: 시스템은 이 문자열에 대해 어떠한 자연어→SQL 변환이나 파싱도 수행하지 않고, 입력된 문자열을 그대로 해당 커넥터의 `executeReadQuery`에 전달한다 — 전달된 문자열이 유효한 SQL이 아니므로 해당 엔진의 구문 오류로 실패하고, 이 실패는 커넥터가 반환하는 일반 `ConnectorError`로 보고된다. 커넥터에 전달된 SQL 문자열이 원본 입력과 바이트 단위로 동일함을 테스트로 확인하고, 자연어 처리 경로나 암묵적 재해석 코드가 존재하지 않음을 코드 리뷰로 확인한다. (REQ-013)

### AC-010: SQL 레벨 교차 엔진 조인이 수행되지 않음 — 독립 전달 검증

- **Given**: 이미 연결된 두 개의 서로 다른 엔진(Oracle, PostgreSQL) 커넥터와 각각의 네이티브 SQL 하위 질의가 주어졌을 때
- **When**: `executeCrossEngineQuery`가 호출되면
- **Then**: 각 커넥터의 `executeReadQuery`에는 해당 하위 질의의 원본 SQL 문자열이 수정 없이 독립적으로 전달된다 — 두 질의를 하나의 SQL `JOIN` 구문으로 재작성하거나, 어느 한쪽 엔진에 다른 쪽의 데이터·질의를 전송하는 코드 경로가 존재하지 않는다. 모든 병합(merge) 연산은 두 결과가 각각 반환된 이후 애플리케이션 코드에서만 수행됨을 테스트와 코드 리뷰로 확인한다. (REQ-014)

### AC-011: 기존 read-only 경계가 그대로 유지됨 — DDL/DML 거부 전파 검증

- **Given**: 좌측 또는 우측 하위 질의 중 하나가 DDL/DML 문(예: `DELETE FROM customers`)인 상황이 주어졌을 때
- **When**: `executeCrossEngineQuery`가 호출되면
- **Then**: 해당 하위 질의는 그 커넥터의 `executeReadQuery`가 `SPEC-DB-001` REQ-009에 정의된 기존 read-only 경계 검증에 의해 거부되며, 이 거부는 커넥터가 원래 반환하는 `ConnectorError`로 — 본 SPEC에 의한 변경 없이 — 그대로 전파된다. (REQ-015)

## 4. 품질 게이트 기준 (Quality Gate Criteria)

- 테스트 커버리지: 85% 이상 (TRUST 5 Tested 기준)
- Lint: ESLint/TypeScript strict 모드에서 경고 0건
- 타입 체크: TypeScript strict 모드 타입 에러 0건
- 재사용 검증: `packages/core/src/connector/Connector.ts`, `packages/core/src/schema/ir.ts`, `packages/core/src/errors/ConnectorError.ts`의 기존 타입이 재정의 없이 import되어 사용됨을 코드 리뷰로 확인
- 통합 테스트: 로컬 PostgreSQL + Oracle XE Docker 환경에서 AC-001~AC-011 전체 통과 (AC-008은 Optional)

## 5. Definition of Done

- [ ] `CrossEngineSubquery` / `JoinSpec` / `CrossEngineQueryResult` / `CrossEngineError` 타입이 `packages/core/src/cross-engine/types.ts`에 정의됨
- [ ] Neutral-type family 기반 join-key 호환성 검증(`checkJoinKeyCompatibility`)이 구현되고 AC-004 통과
- [ ] Coercion directive 우회 경로가 구현되고 AC-005 통과
- [ ] `executeCrossEngineQuery`가 두 하위 질의를 동시 실행하고 AC-001, AC-002 통과
- [ ] Partial failure가 명시적으로 보고되며 AC-003 통과 (성공한 쪽 결과만 반환되는 경로가 코드에 존재하지 않음을 리뷰로 확인)
- [ ] Family별 값 정규화가 구현되고 AC-006 통과
- [ ] 빈 결과 엣지 케이스(AC-007)가 에러로 처리되지 않음
- [ ] 자연어 입력이 SQL 변환 없이 그대로 전달되며 AC-009 통과
- [ ] SQL 레벨 교차 엔진 조인이 수행되지 않고 각 하위 질의가 독립적으로 전달되며 AC-010 통과
- [ ] 기존 커넥터의 read-only 경계가 그대로 유지되며 AC-011 통과
- [ ] 단위/통합 테스트 커버리지 85% 이상
- [ ] 본 SPEC의 Out of Scope 항목(NL 분해, N>2 엔진 조인, MCP 노출, SQL 레벨 조인, 추가 엔진)이 구현에 포함되지 않았음을 코드 리뷰로 확인
- [ ] `packages/mcp-server`에 대한 수정이 없음을 `git diff --stat`으로 확인 (core-only 범위 결정, plan.md §6)
