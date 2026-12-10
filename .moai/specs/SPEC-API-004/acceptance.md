# SPEC-API-004 인수 기준 (acceptance.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-012), `plan.md` (구현 계획)

## 1. Given-When-Then 시나리오 (정상 경로, 최소 2개 이상)

### AC-001: 정상 경로 — 두 connectionId 해석 성공 후 core에 위임, inner join 결과 통과

- **Given**: `ConnectionRegistry`에 등록된 두 개의 유효한 `connectionId`(각각 PostgreSQL, Oracle 엔진)와, 호환되는 join key를 가진 두 하위 질의, `{ type: "inner" }` join 사양이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: 두 `connectionId`가 모두 `Connector`로 해석되고, `executeCrossEngineQuery([subqueryA, subqueryB], { type: "inner" })`가 정확히 그 두 `Connector`와 사양으로 호출되며, 그 반환값(`CrossEngineQueryResult`)이 변형 없이 도구의 `status: "ok"` 출력으로 반환된다. (REQ-001, REQ-002, REQ-003, REQ-004)

### AC-002: 정상 경로 — left join + diagnostics 요청이 core 결과까지 그대로 통과

- **Given**: AC-001과 동일한 두 `connectionId`, `{ type: "left", diagnostics: true }` join 사양이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: `executeCrossEngineQuery`가 `{ type: "left", diagnostics: true }`로 호출되고, core가 반환한 `diagnostics`(per-engine row count) 필드가 도구 출력에 그대로 포함된다. (REQ-003, REQ-004)

## 2. 엣지 케이스 시나리오 (Edge Cases)

### AC-003: 좌측 connectionId 해석 실패 (미등록) — core 미호출, 좌측으로 식별된 에러

- **Given**: 좌측 하위 질의의 `connectionId`가 `ConnectionRegistry`에 등록되지 않은 상황이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: `executeCrossEngineQuery`는 호출되지 않고, 좌측(`left`)이 연결 해석에 실패했음을 식별하는 구조화된 에러(`source: "connection_resolution"`)가 반환된다. (REQ-006)

### AC-004: 우측 connectionId 해석 실패 (연결 에러) — core 미호출, 우측으로 식별된 에러

- **Given**: 우측 하위 질의의 `connectionId`는 등록되어 있으나 `resolveConnector()`가 `status: "error"`(예: `unreachable`)를 반환하는 상황이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: `executeCrossEngineQuery`는 호출되지 않고, 우측(`right`)이 연결 해석에 실패했음을 식별하는 구조화된 에러(`source: "connection_resolution"`)가, 원본 `ConnectorError`를 포함한 채 반환된다. (REQ-006)

### AC-005: 두 연결 해석은 모두 성공하지만 core가 에러를 반환 — 변형 없이 통과

- **Given**: 두 `connectionId`가 모두 성공적으로 해석되지만, join key family 불일치로 `executeCrossEngineQuery`가 `CrossEngineError(reason: "incompatible_join_key_types")`를 반환하는 상황이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: core가 반환한 `CrossEngineError`가 수정 없이 도구의 `status: "error"`(`source: "core"`) 출력으로 그대로 전달된다. (REQ-005, REQ-008)

### AC-006: 정상 완료 후 두 커넥터 모두 disconnect

- **Given**: AC-001과 동일한 정상 경로 상황이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구 호출이 `status: "ok"`로 완료되면
- **Then**: 해석된 두 `Connector` 인스턴스 모두에서 `disconnect()`가 정확히 한 번씩 호출된다. (REQ-007)

### AC-007: core 에러 경로에서도 두 커넥터 모두 disconnect

- **Given**: AC-005와 동일하게 두 연결 해석은 성공하지만 core가 `CrossEngineError`를 반환하는 상황이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구 호출이 `status: "error"`(`source: "core"`)로 완료되면
- **Then**: 해석된 두 `Connector` 인스턴스 모두에서 `disconnect()`가 정확히 한 번씩 호출된다 — core 에러가 disconnect 호출을 누락시키지 않는다. (REQ-007)

### AC-008: 부분 해석 실패 시, 해석에 성공한 쪽만 disconnect

- **Given**: AC-003과 동일하게 좌측 `connectionId` 해석이 실패하고 우측은 성공하는 상황이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구 호출이 `status: "error"`(`source: "connection_resolution"`)로 완료되면
- **Then**: 해석에 성공한 우측 `Connector`에서만 `disconnect()`가 호출되고, 해석되지 않은 좌측에 대해서는 `disconnect()`가 호출되지 않는다(해석되지 않은 커넥터 인스턴스 자체가 존재하지 않으므로). (REQ-007)

## 3. 금지 요구사항 검증 (Unwanted Requirements Verification)

### AC-009: 정확히 2개가 아닌 하위 질의 개수는 입력 스키마 레벨에서 거부됨

- **Given**: `subqueries` 필드에 1개 또는 3개의 원소를 담은 요청이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: 도구 핸들러 로직에 도달하기 전에 입력 스키마 검증(Zod 2-튜플)에서 거부된다 — `executeCrossEngineQuery`는 호출되지 않는다. (REQ-009)

### AC-009b: Connector 인스턴스 형태(객체)의 연결 참조는 입력 스키마 레벨에서 거부됨

- **Given**: 하위 질의의 연결 참조 필드(`connectionId`)에 문자열이 아닌, `Connector` 인스턴스의 JS 객체 형태(예: `connect`/`disconnect`/`executeReadQuery` 메서드를 가진 객체, 또는 임의의 비-문자열 객체/배열/숫자)를 모사한 값이 담긴 요청이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: 도구 핸들러 로직에 도달하기 전에 입력 스키마 검증(Zod `connectionId: z.string()`)에서 거부된다 — `ConnectionRegistry.resolveConnector()`와 `executeCrossEngineQuery`는 모두 호출되지 않는다. (REQ-012)

### AC-010: SPEC-DB-003 로직이 이 레이어에 재구현되지 않음 — 코드 리뷰 검증

- **Given**: 구현이 완료된 상황이 주어졌을 때
- **When**: `packages/mcp-server/src/tools/execute-cross-engine-query.ts` 코드를 리뷰하면
- **Then**: join-key family 호환성 판단, 값 정규화, 병합(merge) 알고리즘, partial-failure 판정 로직이 이 파일에 존재하지 않으며, 이 파일은 입력 변환 → `executeCrossEngineQuery` 호출 → 출력 변환만 수행함을 확인한다. (REQ-008)

### AC-011: 쓰기 가능 도구가 노출되지 않고, 기존 read-only 경계가 변경되지 않음

- **Given**: 하위 질의 중 하나가 DDL/DML 문(예: `DELETE FROM customers`)인 상황이 주어졌을 때
- **When**: `execute_cross_engine_query` 도구가 호출되면
- **Then**: 해당 하위 질의는 `SPEC-DB-001` REQ-009에 정의된 기존 read-only 경계 검증(각 커넥터의 `executeReadQuery` 내부)에 의해 거부되며, 이 거부는 `SPEC-DB-003` REQ-015를 거쳐 — 본 SPEC에 의한 변경 없이 — `CrossEngineError(reason: "subquery_failed")`로 그대로 전파된다. 이 SPEC은 새로운 쓰기 가능 MCP 도구를 등록하지 않는다. (REQ-010)

### AC-012: 응답 payload에 원시 자격증명이 포함되지 않음

- **Given**: 정상 경로(AC-001) 또는 에러 경로(AC-003~AC-005) 중 어느 쪽이든 완료된 상황이 주어졌을 때
- **When**: 도구의 `structuredContent`/`content` 응답을 검사하면
- **Then**: 비밀번호, API 키 등 원시 자격증명 필드가 어디에도 포함되어 있지 않다. (REQ-011)

## 4. 품질 게이트 기준 (Quality Gate Criteria)

- 테스트 커버리지: 85% 이상 (TRUST 5 Tested 기준)
- Lint: ESLint/TypeScript strict 모드에서 경고 0건
- 타입 체크: TypeScript strict 모드 타입 에러 0건
- 재사용 검증: `packages/core`의 `executeCrossEngineQuery` 및 관련 타입, `packages/mcp-server`의 `ConnectionRegistry`가 재정의 없이 import되어 사용됨을 코드 리뷰로 확인
- 스키마 검증: `subqueries` 2-튜플 강제, `joinKey`/`join` 필드명이 `SPEC-DB-003` 타입과 일치함을 타입 테스트로 확인
- 통합 테스트: 로컬 PostgreSQL + Oracle XE Docker 환경에서 AC-001~AC-012 전체 통과 가능(모킹 기반 단위 테스트가 1차 수단)

## 5. Definition of Done

- [ ] `execute_cross_engine_query` 입력/출력 Zod 스키마가 `packages/mcp-server/src/schemas/connections.ts`에 정의됨 (2-튜플 강제 포함)
- [ ] `buildExecuteCrossEngineQueryResult` 핸들러가 두 `connectionId`를 병렬 해석하고 AC-001~AC-004 통과
- [ ] 연결 해석 실패와 core 에러가 `source` 태그로 구분되어 반환되며 AC-003~AC-005 통과
- [ ] 모든 경로(성공/core 에러/부분 해석 실패)에서 해석에 성공한 커넥터가 정확히 disconnect되며 AC-006~AC-008 통과
- [ ] 2개가 아닌 하위 질의 개수가 스키마 레벨에서 거부되며 AC-009 통과
- [ ] 문자열이 아닌 `Connector` 객체 형태(또는 그 외 비-문자열 값)의 연결 참조가 스키마 레벨에서 거부되며 AC-009b 통과(REQ-012)
- [ ] `SPEC-DB-003` 로직이 이 레이어에 재구현되지 않았음을 코드 리뷰로 확인(AC-010)
- [ ] 기존 read-only 경계가 변경 없이 유지되며 AC-011 통과
- [ ] 응답 payload에 원시 자격증명이 없음을 확인(AC-012)
- [ ] `registerExecuteCrossEngineQueryTool(server, registry)`가 `createServer()`에 등록됨
- [ ] 단위/통합 테스트 커버리지 85% 이상
- [ ] 본 SPEC의 Out of Scope 항목(쓰기 도구, GUI, SPEC-DB-003 로직 재구현, N>2 엔진 조인, NL 분해, 페이지네이션/스트리밍)이 구현에 포함되지 않았음을 코드 리뷰로 확인
