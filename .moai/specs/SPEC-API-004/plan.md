# SPEC-API-004 구현 계획 (plan.md)

> 연관 문서: `spec.md` (요구사항), `acceptance.md` (인수 기준)

## 1. 배경 및 목표

`SPEC-DB-003`이 `packages/core`에 완성한 `executeCrossEngineQuery`는 외부에 노출되지 않은 상태다. `SPEC-DB-003/spec.md` §6과 `plan.md` §2.1이 이 노출 작업을 명시적으로 "가칭 `SPEC-API-004`"로 이양했다. 본 SPEC은 그 노출을 완성한다: 완료 시점에 `packages/mcp-server`는 `execute_cross_engine_query` MCP 도구를 제공해야 하며, AI 클라이언트가 두 개의 `connectionId` + SQL + join 사양을 한 번의 도구 호출로 전달하면 병합 결과(또는 구조화된 에러)를 받을 수 있어야 한다.

## 2. 핵심 설계 결정 (변경 가능성 높은 순서로 정렬)

변경 가능성이 높은(되돌리기 어려운) 결정을 먼저 다루고, 기계적인 작업은 뒤쪽(§7)에 배치한다.

### 2.1 connectionId 해석 책임 소재 — 변경 영향도: 높음 (가장 먼저 합의해야 하는 결정)

**결정: 이 MCP 도구가 `ConnectionRegistry.resolveConnector()`를 직접 호출하여 `connectionId → Connector` 해석을 스스로 수행한다.**

이것은 선택의 여지가 있는 설계 취향이 아니라, 두 가지 사실에 의해 **강제된** 결정이다 (spec.md §3.1에 상세 기술):

1. MCP 도구의 입력은 JSON/Zod로 직렬화 가능한 값만 허용한다. `SPEC-DB-003`의 `CrossEngineSubquery.connector`는 살아있는 `Connector` 인스턴스이며 직렬화할 수 없다 — "호출자가 이미 연결된 Connector를 넘긴다"는 경로는 프로토콜상 존재할 수 없다.
2. 기존 3개 도구(`list_connections`/`introspect_schema`/`execute_read_query`)가 이미 동일한 `resolveConnector(connectionId)` 패턴을 사용한다. 이를 재사용하면 AI 클라이언트 입장에서 새로운 연결 식별 방식을 학습할 필요가 없고, `packages/mcp-server` 내부의 연결-해석 책임이 한 곳(`ConnectionRegistry`)에 유지된다.

대안으로 고려했으나 기각한 설계: "핸들러가 아니라 `ConnectionRegistry`에 2-connectionId 전용 메서드(예: `resolveConnectorPair`)를 추가"하는 방식. 기각 사유 — 기존 `resolveConnector(connectionId)` 단일 메서드를 두 번 병렬 호출하는 것으로 충분하며, `ConnectionRegistry` 인터페이스(`SPEC-API-002`의 fan_in>=3 `@MX:ANCHOR` 대상)에 새 메서드를 추가하면 그 인터페이스의 변경 영향도가 불필요하게 커진다. 단일 메서드를 호출부에서 두 번 조합하는 쪽이 기존 계약을 건드리지 않는다.

### 2.2 입력/출력 스키마 설계 — 변경 영향도: 높음

- 도구 입력(`subqueries`)은 **정확히 길이 2의 튜플**(Zod `z.tuple([...])`)로 강제한다 — REQ-009(2개 초과/미달 거부)를 스키마 레벨에서 구현. 두 번째 입력 유효성 검사(런타임 길이 체크)를 핸들러에 중복 작성하지 않는다.
- 각 하위 질의 원소는 `connectionId`, `sql`, `joinKey: { joinKeyColumn, joinKeySource: { table, column } }`를 가진다 — `SPEC-DB-003`의 `JoinKeySpec`/`JoinKeySource` 필드명과 **동일한 이름**을 사용해 두 레이어 간 변환 시 필드 재명명(renaming) 코드를 없앤다.
- `join` 입력은 `SPEC-DB-003`의 `JoinSpec`과 동일한 필드(`type: "inner" | "left"`, `coerce?`, `diagnostics?`)를 그대로 미러링한다.
- 출력은 기존 3개 도구와 동일한 `discriminatedUnion("status", [ok, error])` 패턴을 따른다 — `ok`는 `executeCrossEngineQuery`가 반환하는 `CrossEngineQueryResult`를 그대로 담고(§2.3 참조), `error`는 두 가지 에러 출처(연결 해석 실패 / core의 `CrossEngineError`) 중 하나를 담는다.
- 영향 범위: 이 스키마 모양이 정해지면 핸들러 함수의 변환 로직과 테스트 전체가 이 모양에 의존한다. 변경 시 하위 호환성에 영향.

### 2.3 에러 출처 2종의 구분 — 변경 영향도: 중간

두 가지 서로 다른 실패 유형을 혼동 없이 전달해야 한다:

- **연결 해석 실패** (이 SPEC이 새로 도입하는 유형): `connectionId`가 레지스트리에 없거나(`not_found`) 연결 자체가 실패(`error`)한 경우. `executeCrossEngineQuery`는 아직 호출되지 않은 상태다.
- **core 실행 에러** (`SPEC-DB-003`이 이미 정의한 `CrossEngineError`): 두 연결이 모두 성공한 뒤, `executeCrossEngineQuery` 내부에서 발생하는 실패(`subquery_failed`, `incompatible_join_key_types`, `join_key_not_found`).

결정: 출력 스키마의 `error` 분기는 두 출처를 태그로 구분한다(예: `source: "connection_resolution" | "core"`) — 기존 `execute_read_query` 등의 단일 에러 출처 패턴보다 한 단계 더 세분화되지만, 호출자가 "어느 단계에서 실패했는지"를 알 수 있어야 재시도/디버깅이 가능하다. `source: "connection_resolution"`일 때는 추가로 어느 쪽(`left`/`right`)이 실패했는지를 포함한다.

## 3. 마일스톤 (Priority 기반, 시간 추정 없음)

변경 가능성이 높은 결정(스키마/인터페이스)을 앞에, 기계적 작업을 뒤에 배치한다.

- **M1** (Priority High): `packages/mcp-server/src/schemas/connections.ts`에 `execute_cross_engine_query` 입력/출력 Zod 스키마 추가 — `subqueries` 2-튜플, `JoinKeySpec`/`JoinSpec` 미러 타입, 연결-해석-실패/core-에러 2종을 구분하는 출력 유니온 (§2.2, §2.3 결정의 구현)
- **M2** (Priority High): `packages/mcp-server/src/tools/execute-cross-engine-query.ts` — `buildExecuteCrossEngineQueryResult(registry, input)` 핸들러: (a) 두 `connectionId`를 `Promise.all`로 병렬 해석 → (b) 해석 실패 시 구조화된 에러 반환(core 미호출) → (c) 두 해석 성공 시 `CrossEngineSubquery` 2개 구성 후 `executeCrossEngineQuery` 위임 → (d) `finally`에서 해석에 성공한 모든 커넥터 `disconnect()`
- **M3** (Priority High): `packages/mcp-server/src/server.ts`에 `registerExecuteCrossEngineQueryTool(server, registry)` 호출 추가 (기존 3개 도구와 동일한 `createServer()` 등록 패턴)
- **M4** (Priority Medium, 기계적 작업 — 마지막 배치): 단위 테스트(정상 병합 위임, 좌/우 연결 해석 실패, core 에러 통과, diagnostics 통과, 2-튜플 스키마 강제, disconnect 보장 — 성공/실패 양쪽 경로), 커버리지 확인, `@MX:ANCHOR`/`@MX:SPEC` 태깅, README/CHANGELOG 반영은 sync 단계로 이양

## 4. 기술 스택 세부사항

- 런타임: Node.js LTS, TypeScript (`SPEC-DB-001`/`SPEC-API-002`/`SPEC-DB-003`과 동일 — 재확정 불필요)
- 재사용: `@dbmind/core`의 `executeCrossEngineQuery`/`CrossEngineSubquery`/`JoinSpec`/`CrossEngineQueryResult`/`CrossEngineError`/`isCrossEngineError`(`SPEC-DB-003`), `packages/mcp-server/src/registry/ConnectionRegistry.ts`의 `ConnectionRegistry`/`resolveConnector`(`SPEC-API-002`)를 그대로 import — 재정의 금지
- 신규 모듈 위치: `packages/mcp-server/src/tools/execute-cross-engine-query.ts` (기존 `tools/` 디렉터리에 4번째 파일로 추가 — 새 하위 디렉터리 불필요, 기존 3개 도구와 동일 평면)
- 로컬 테스트: 레지스트리/core 함수를 모킹한 단위 테스트가 1차 수단(기존 3개 도구 테스트와 동일 전략); 통합 테스트는 `SPEC-DB-003`이 이미 구축한 PostgreSQL(Docker)/Oracle(XE Docker) 환경 재사용

## 5. 위험 분석 및 완화책 (Risk Analysis & Mitigation)

| 위험 | 영향 | 완화책 |
|---|---|---|
| 연결 해석 실패와 core 실행 에러를 구분하지 않고 동일한 에러 모양으로 반환 → 호출자가 재시도 전략을 세울 수 없음 | 디버깅 비용 증가, AI 클라이언트의 부적절한 재시도(예: 애초에 등록되지 않은 connectionId로 동일 요청 재시도) | §2.3 결정대로 출력 스키마에 `source` 태그를 두어 두 실패 유형을 명시적으로 구분(M1) |
| 두 `connectionId` 해석을 직렬로 수행하여 불필요한 지연 발생 | `executeCrossEngineQuery`가 이미 두 하위 질의를 동시 실행하는 설계 의도와 비대칭 — 해석 단계에서 이미 지연이 누적됨 | `Promise.all`로 두 해석을 병렬 수행(M2) — `SPEC-DB-003`의 `Promise.allSettled` 동시성 원칙과 일관성 유지 |
| 해석에 성공한 커넥터 중 하나만 `disconnect()`되고 나머지가 누수(leak)됨 — 특히 core 에러 경로나 예외 발생 경로에서 발생하기 쉬움 | DB 연결 풀 고갈, 장시간 실행 시 리소스 누수 | `finally` 블록에서 해석에 성공한 모든 커넥터를 무조건 `disconnect()` — 기존 3개 도구가 각자 `finally`에서 단일 커넥터를 처리하는 패턴을 2-커넥터로 확장(M2). 테스트로 성공/core-에러/부분-해석-실패 각 경로에서 disconnect 호출 여부를 검증(M4) |
| `SPEC-DB-003`의 로직(호환성 검증, 정규화, 병합)을 "편의상" 핸들러에 일부 복제 — 예: 입력 유효성 검사를 핑계로 join-key family 체크를 미리 수행 | REQ-008 위반, 두 레이어의 로직이 분기되어 향후 `executeCrossEngineQuery` 변경 시 이 도구가 조용히 구버전 로직을 유지하게 됨 | 핸들러 코드 리뷰 체크리스트에 "이 함수가 `executeCrossEngineQuery`를 호출하기 전에 join-key 관련 판단을 내리는 코드가 있는가?"를 명시(M2, M4) — 있다면 즉시 제거 |
| 입력 스키마의 `subqueries` 튜플이 2개 초과/미달 요청을 거부하지 못함(예: `z.array()`로 잘못 구현) | REQ-009 위반 — core 레이어가 암묵적으로 배열의 첫 2개 원소만 사용하거나 런타임 에러 발생 | `z.tuple([subquerySchema, subquerySchema])`로 정확히 2-튜플 강제(M1), 3개 이상/1개 입력에 대한 스키마 거부 테스트 작성(M4) |

## 6. 재사용 범위 요약 (명시적 재확인)

이 SPEC은 신규 비즈니스 로직을 도입하지 않는다 — `packages/core`의 `executeCrossEngineQuery`(병합/호환성/정규화)와 `packages/mcp-server`의 `ConnectionRegistry`(연결 해석)를 조합하는 **입력/출력 변환 레이어**만 추가한다. 신규로 작성되는 유일한 판단 로직은 "두 `connectionId` 해석이 모두 성공했는가"뿐이다(§2.3).

## 7. 작업 분해 구조 (Task Decomposition) — 기계적 배치 목록

- `packages/mcp-server/src/schemas/connections.ts` — `executeCrossEngineQueryInputShape`, `executeCrossEngineQueryOutputShape`, 관련 하위 타입 스키마 추가 (§2.2, §2.3)
- `packages/mcp-server/src/tools/execute-cross-engine-query.ts` — `buildExecuteCrossEngineQueryResult`, `registerExecuteCrossEngineQueryTool` (§2.1, M2)
- `packages/mcp-server/src/server.ts` — `registerExecuteCrossEngineQueryTool(server, registry)` 호출 추가 (M3)
- `packages/mcp-server/tests/execute-cross-engine-query.test.ts` (또는 기존 테스트 파일 배치 관례에 맞는 경로) — 단위 테스트 (M4)

## 8. 참고 / 연관 SPEC

- `SPEC-DB-003` (선행, 완료) — `executeCrossEngineQuery` 및 그 타입을 그대로 소비하는 대상. 이 SPEC을 명시적 후속 과제로 지칭했다.
- `SPEC-API-002` (선행, 완료) — `ConnectionRegistry`/도구 등록 패턴을 그대로 재사용하는 대상.
- `SPEC-DB-001` (계보상 선행, 완료) — `Connector`/`ConnectorError`의 read-only 경계가 이 SPEC을 거쳐도 변경 없이 유지됨(REQ-010).
