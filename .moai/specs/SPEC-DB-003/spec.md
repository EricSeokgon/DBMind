---
id: SPEC-DB-003
title: "이종 엔진 교차 질의(cross-engine) 분해 결과 병합 및 조인 — Oracle + PostgreSQL"
version: "0.1.0"
status: in-progress
created: 2026-12-09
updated: 2026-12-09
author: ircp
priority: P0
phase: "v0.1.0"
module: "packages/core"
lifecycle: spec-anchored
tags: "database, cross-engine, join, oracle, postgresql, core, heterogeneous-query"
issue_number: 0
depends_on: [SPEC-DB-001, SPEC-API-002]
tier: M
---

## HISTORY

### v0.1.0 (2026-12-09)

- 최초 작성 (draft). `product.md` §3.1("이종 멀티 엔진 자연어 통합 질의" — DBMind의 핵심 차별 가치)을 실현하는 기초 레이어로, `SPEC-DB-001/spec.md` §6 "Out of Scope — 이종 엔진 교차 질의(cross-engine) 분해/조인"과 `SPEC-API-002/spec.md` §6 "Out of Scope — 서버 사이드 cross-engine 질의 오케스트레이션/집계"에서 명시적으로 이 SPEC(SPEC-DB-003)으로 범위를 이양한 두 항목을 구현 대상으로 삼는다.
- `SPEC-DB-001/plan.md` §5 위험 분석에 기록된 "공통 IR 모델이 두 엔진의 타입 차이를 과도하게 단순화 → 향후 cross-engine 질의에서 타입 불일치 버그" 위험을 본 SPEC의 join-key 타입 호환성 검증 요구사항(REQ-009, REQ-010, REQ-012)으로 직접 해소한다.
- 작성자: ircp
- 상태: draft — 아직 코드 구현 없음. `SPEC-DB-001`, `SPEC-API-002` 모두 `status: completed` 상태에서 작성 시작.
- plan-auditor 1차 리뷰(`.moai/reports/plan-audit/SPEC-DB-003-review-1.md`) 피드백 반영: (D1) REQ-007의 join-key 거부 트리거를 §5 NFR과 완전히 일치시키도록 opaque family 동일 타입 거부 규칙을 명시하고 §5 NFR을 그 REQ의 순수 재서술로 재작성; (D2) REQ-009~REQ-011(금지 요구사항)에 각각 대응하는 AC-009~AC-011 3건 신규 추가; (D3) AC-006의 인용을 "§5 NFR"에서 신설 REQ(값 정규화)로 교정; (D4) REQ-012의 GEARS 패턴을 `Where`(capability-gate 오용)에서 `When`(이벤트 기반)으로 재분류; (D5) REQ-006·REQ-007의 복합(chained) 트리거/응답 절을 단일 트리거 REQ로 분리. 이상의 분리/재분류로 REQ 전체가 REQ-001~REQ-015로 재번호됨(Tier M 상한 16건 이내).

---

## 1. 개요 (Overview)

DBMind의 가장 중요한 차별 기능은 **이종(heterogeneous) 멀티 엔진 자연어 통합 질의**다(`product.md` §3.1, 결정됨). `SPEC-DB-001`이 Oracle/PostgreSQL 각각에 대한 `Connector` 공통 인터페이스와 엔진 중립 스키마 IR을 제공했고, `SPEC-API-002`가 그 위에 MCP 도구 표면(`list_connections`/`introspect_schema`/`execute_read_query`)을 노출했다. 그러나 두 SPEC 모두 "하나의 질의를 엔진별 하위 질의로 분해한 뒤, 그 결과를 애플리케이션 레벨에서 병합(조인에 준하는 연산)하는 로직"을 명시적으로 범위 밖으로 남겼다 — `SPEC-API-002`의 MVP는 AI 클라이언트가 `execute_read_query`를 두 번 호출해 결과를 **직접** 조합하는 방식에 의존한다.

본 SPEC은 이 공백을 채운다: 이미 분해된(already-decomposed) 두 개의 엔진별 네이티브 SQL 하위 질의(subquery)와 조인 사양(join key)을 입력으로 받아, 각 엔진의 `Connector`를 통해 동시에 실행하고 그 결과를 애플리케이션 코드에서 병합하는 **코어 라이브러리 기능**을 정의한다. 자연어 → 하위 질의 분해 자체는 여전히 범위 밖이며(AI 클라이언트가 수행, `SPEC-API-002`의 기존 결정 유지), SQL 레벨 조인(Oracle+PostgreSQL 간에는 원천적으로 불가능)도 범위 밖이다.

## 2. 용어 정의 (Glossary)

| 용어 | 정의 |
|---|---|
| Subquery | 이미 분해되어 하나의 엔진을 대상으로 하는 네이티브 SQL 문자열. 자연어→SQL 변환은 이 SPEC의 범위가 아니다 |
| Join key | 두 하위 질의의 결과를 병합할 때 매칭 기준이 되는 컬럼. 각 하위 질의마다 결과 컬럼명(`joinKeyColumn`)과 그 컬럼의 원천 테이블/컬럼(`joinKeySource`) — IR 타입 조회를 위한 — 을 함께 지정한다 |
| Neutral-type family | `SchemaIR`(`SPEC-DB-001`)의 `NeutralColumnType`을 상위 호환성 그룹으로 묶은 분류 — 숫자(integer/float), 문자열(string), 시간(date/timestamp), 불리언(boolean), 비교 불가(binary/json/unknown) |
| Join-key 타입 호환성 검증 | 두 join key 컬럼의 `neutralType`이 같은 family에 속하는지 실행 전에 검사하는 절차. 불일치 시 명시적 coercion 없이는 질의를 거부한다 |
| Coercion directive | 호출자가 타입 패밀리 불일치를 알고도 명시적으로 병합을 강행하겠다는 의도를 담은 옵션(`{ coerce: "toString" \| "toNumber" }`) |
| Partial failure | 두 하위 질의 중 하나는 성공하고 다른 하나는 실패하는 상태. 성공한 쪽의 결과만 조용히 반환하는 것은 금지된다(REQ-008) |
| 2-way join | 정확히 두 개의 하위 질의/커넥터 간의 병합. 본 SPEC의 MVP는 2-way join만 지원한다(N>2는 범위 밖) |

## 3. 범위 (In Scope) 요약

- `packages/core`에 새 하위 모듈(`cross-engine`)로 추가되는 `executeCrossEngineQuery(subqueries, join)` 함수 — 정확히 2개의 `CrossEngineSubquery`(각각 이미 연결된 `Connector` 인스턴스 + 네이티브 SQL + join key 지정)와 1개의 `JoinSpec`을 입력으로 받는다
- 두 하위 질의의 동시(concurrent) 실행과 애플리케이션 레벨 병합(inner / left)
- Partial failure 처리 — 한쪽 하위 질의 실패 시 어느 쪽이 실패했는지 구조화된 에러로 보고, 병합을 수행하지 않음
- Join-key 타입 호환성 검증 — 각 커넥터의 `introspectSchema()` IR을 조회해 join key 컬럼의 `neutralType`을 비교, 호환 family가 다르면 명시적 coercion 없이 거부
- Join-key 값 정규화 — family 내에서도 드라이버별 표현 차이(예: Oracle NUMBER가 문자열로 반환되는 경우)를 흡수하는 비교 로직

## 4. EARS 요구사항 (Requirements)

### 4.1 Ubiquitous Requirements (상시 요구사항)

- **REQ-001**: THE SYSTEM SHALL provide a single `executeCrossEngineQuery` function in `packages/core` accepting exactly two already-decomposed per-engine subqueries (each paired with an already-connected `Connector` instance from `SPEC-DB-001`) plus a join specification, and returning either a merged cross-engine result or a structured cross-engine error.
- **REQ-002**: THE SYSTEM SHALL represent every merged cross-engine result row as a namespaced union of both subqueries' columns (left-side and right-side columns distinguishable by namespace), so no column-name collision across engines is possible.

### 4.2 Event-driven Requirements (이벤트 기반 요구사항)

- **REQ-003**: WHEN `executeCrossEngineQuery` is invoked and the join-key type compatibility check (REQ-009, REQ-010) passes, THE SYSTEM SHALL execute both subqueries concurrently against their respective connectors via `executeReadQuery`.
- **REQ-004**: WHEN the join specification designates `inner`, THE SYSTEM SHALL return only merged rows whose normalized join-key value is present in both subqueries' results.
- **REQ-005**: WHEN the join specification designates `left`, THE SYSTEM SHALL return every left-subquery row, with right-subquery columns set to `null` for any row whose join-key value has no match on the right side.
- **REQ-006**: WHEN merging two subqueries' results whose join-key columns belong to the same compatible neutral-type family (§5 family table), THE SYSTEM SHALL normalize each side's join-key value per that family's normalization rule (numeric family → `Number()` conversion, textual family → trim-then-compare, temporal family → ISO-8601 string normalization) before evaluating value equality.
- **REQ-007**: WHEN either subquery's `executeReadQuery` call returns a structured connector error, THE SYSTEM SHALL return a structured cross-engine error identifying which subquery (left or right) failed and carrying the underlying connector error.
- **REQ-008**: WHEN either subquery's `executeReadQuery` call returns a structured connector error, THE SYSTEM SHALL NOT perform the merge or return the successful side's rows alone.
- **REQ-009**: WHEN `executeCrossEngineQuery` is invoked, THE SYSTEM SHALL resolve each subquery's declared join-key column to its `neutralType` via the matching connector's `introspectSchema()` IR.
- **REQ-010**: WHEN the two neutral types resolved by REQ-009 belong to different compatibility families (§5 family table), OR WHEN either resolved neutral type belongs to the opaque family (`binary`/`json`/`unknown`, §5 family table) — including when both sides resolve to the same opaque type, THE SYSTEM SHALL reject the query with a structured `incompatible_join_key_types` error before executing either subquery, unless an explicit coercion directive is supplied (REQ-012).
- **REQ-011**: WHEN the caller supplies a diagnostics-request option to `executeCrossEngineQuery`, THE SYSTEM SHALL include, alongside the merged result, the row count independently contributed by each subquery prior to merge. (우선순위: 보조 기능 — 미충족 시 릴리스 블로커 아님; §3 범위 요약의 핵심 기능 목록에는 포함되지 않음.)

### 4.3 State-driven Requirements (상태 기반 요구사항)

- **REQ-012**: WHILE an explicit coercion directive is supplied by the caller for a given join key, THE SYSTEM SHALL bypass the type-family compatibility rejection (REQ-010) for that join key and proceed using coercion-normalized value comparison during merge.

### 4.4 Unwanted Requirements (금지 요구사항)

- **REQ-013**: THE SYSTEM SHALL NOT accept or process natural-language query text as a subquery input — every subquery SHALL be a pre-decomposed native SQL string; natural-language-to-subquery decomposition remains delegated to the AI client (`SPEC-API-002`'s existing decision) and is out of this SPEC's scope.
- **REQ-014**: THE SYSTEM SHALL NOT attempt a SQL-level join across the two connectors' native query engines — all join/merge computation SHALL occur in application code after both subqueries' results are retrieved independently.
- **REQ-015**: THE SYSTEM SHALL NOT bypass each connector's existing read-only boundary (`SPEC-DB-001` REQ-009) — a subquery that `executeReadQuery` itself rejects as DDL/DML SHALL surface as the existing connector error, unchanged by this SPEC.

## 5. 비기능 요구사항 및 제약 (Non-Functional Requirements / Constraints)

- **Join-key neutral-type family table** (REQ-006, REQ-010, REQ-012가 참조하는 호환성/정규화 분류):

  | Family | 포함되는 `NeutralColumnType` |
  |---|---|
  | numeric | `integer`, `float` |
  | textual | `string` |
  | temporal | `date`, `timestamp` |
  | boolean | `boolean` |
  | opaque (항상 비호환 — coercion 필수) | `binary`, `json`, `unknown` |

  같은 family 내 조합(opaque family 제외)은 자동 호환으로 간주한다(예: `integer` ~ `float`, `date` ~ `timestamp`). REQ-010에 명시된 대로, (a) 두 타입이 서로 다른 family에 속하거나, (b) 둘 중 하나라도 `opaque` family(`binary`/`json`/`unknown`)에 속하면 — 양쪽이 같은 opaque 타입이어도 — 명시적 coercion directive 없이는 거부된다(의미 없는 바이트/JSON 동등 비교를 막기 위함). 본 문단은 REQ-010의 내용을 설명을 위해 재서술한 것이며, REQ-010에 없는 추가 제약을 부과하지 않는다.
- **성능**: 두 하위 질의는 순차가 아닌 동시(concurrent) 실행이어야 한다(REQ-003). 개별 하위 질의의 타임아웃은 각 `Connector.executeReadQuery` 구현에 위임하며, 이 SPEC은 상한을 추가로 부과하지 않는다.
- **값 정규화**: 같은 neutral-type family에 속하더라도 드라이버별 런타임 값 표현이 다를 수 있다(예: Oracle Thin mode의 NUMBER가 문자열로 반환되는 경우). 병합 비교 직전에 family별 정규화(숫자 family → `Number()`, 문자열 family → trim 후 비교, 시간 family → ISO 문자열로 정규화)를 거쳐야 한다(REQ-006; `SPEC-DB-001/plan.md` §5 위험 항목에 대한 직접 대응).
- **호환성**: Node.js LTS, TypeScript (`tech.md` §1 결정 유지). 기존 `packages/core`의 `Connector`/`SchemaIR`/`ConnectorError` 타입을 재사용하며 재정의하지 않는다.
- **MVP 범위 한정**: 정확히 2개 엔진(Oracle + PostgreSQL) 조합, 2-way join만 지원한다. N>2 엔진 동시 조인은 범위 밖(§6 참조).

## 6. 범위 제외 (Out of Scope / What NOT to Build)

다음 항목은 이 SPEC의 범위에서 명시적으로 제외한다 (out of scope).

### Out of Scope — 자연어 → 하위 질의 분해

- 자연어 질의를 엔진별 네이티브 SQL 하위 질의로 분해(decompose)하는 로직은 포함하지 않는다. 이 책임은 AI 클라이언트에 위임된 채 유지된다(`SPEC-API-002/spec.md` §6 결정 유지). 본 SPEC의 입력은 이미 분해된 SQL 문자열이다.

### Out of Scope — 2개 초과 엔진 동시 조인 (N>2-way join)

- MVP는 정확히 2개의 하위 질의/커넥터 조합만 지원한다. 3개 이상의 엔진을 동시에 조인하는 기능은 이 SPEC의 범위가 아니며, 2-way 검증이 안정화된 이후 별도 SPEC에서 일반화를 다룬다.

### Out of Scope — MCP 도구 노출 (예: `execute_cross_engine_query`)

- 본 SPEC은 `packages/core`의 라이브러리 기능만 추가한다. 이 기능을 MCP 도구로 외부에 노출하는 작업(`SPEC-API-002`가 "서버 사이드 cross-engine 오케스트레이션"으로 지칭하며 향후 승격 가능성을 언급한 바로 그 항목)은 이 SPEC에 포함하지 않는다. 결정 근거는 `plan.md` §3(core-vs-MCP 노출 범위 결정)을 참조.

### Out of Scope — 쓰기 작업 및 승인/롤백 플로우

- DDL/DML 쓰기 실행, 쓰기 전 사람 승인 UI/흐름은 이 SPEC에 포함하지 않는다(`SPEC-DB-001/spec.md` §6, `product.md` §3.4 결정 유지).

### Out of Scope — SQL 레벨 교차 엔진 조인

- Oracle과 PostgreSQL 간의 SQL 레벨 `JOIN`은 원천적으로 불가능하다(서로 다른 쿼리 엔진). 이 SPEC은 애플리케이션 레벨 병합만 제공하며, 데이터베이스 레벨의 federated query/foreign data wrapper 유사 기능은 범위 밖이다.

### Out of Scope — 추가 엔진 지원 (MongoDB 등 NoSQL)

- `product.md` §3.2 로드맵상의 문서형(NoSQL) 엔진(MongoDB 등)과의 교차 질의는 이 SPEC의 MVP 범위가 아니다. 관계형↔관계형(Oracle+PostgreSQL) 검증이 먼저다.

## 7. 의존성 (Dependencies)

- **`SPEC-DB-001` (필수 선행, 완료됨)** — `Connector` 인터페이스, `SchemaIR`/`ColumnIR`/`NeutralColumnType`, `ConnectorError`를 그대로 소비한다. 재정의하지 않는다.
- **`SPEC-API-002` (계보상 의존, 완료됨)** — 기술적 인터페이스 의존은 아니다(본 SPEC은 `packages/core`에만 영향을 주며 `packages/mcp-server`를 수정하지 않는다, §6 참조). 다만 두 선행 SPEC(`SPEC-DB-001` §6, `SPEC-API-002` §6) **모두**가 이 SPEC을 명시적 후속 과제로 지칭했으므로, 계보적 의존성으로 `depends_on`에 함께 기록한다. `SPEC-API-002`가 "AI 클라이언트가 두 번 호출해 직접 조합"으로 정의한 MVP 동작은 본 SPEC 완료 후에도 변경되지 않는다(§6 Out of Scope — MCP 도구 노출).

## 8. 참고 문서 (References)

- `.moai/project/product.md` §3.1, §3.2
- `SPEC-DB-001/spec.md` §6 "Out of Scope — 이종 엔진 교차 질의(cross-engine) 분해/조인"
- `SPEC-DB-001/plan.md` §2.1, §5 (IR 설계 및 타입 단순화 위험)
- `SPEC-API-002/spec.md` §6 "Out of Scope — 서버 사이드 cross-engine 질의 오케스트레이션/집계"
- `packages/core/src/connector/Connector.ts`, `packages/core/src/schema/ir.ts`, `packages/core/src/errors/ConnectorError.ts`
