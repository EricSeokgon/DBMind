---
id: SPEC-API-004
title: "MCP 서버 — 이종 엔진 통합 질의 도구 노출"
version: "0.1.0"
status: in-progress
created: 2026-12-10
updated: 2026-12-10
author: ircp
priority: P1
phase: "v0.2.0"
module: "packages/mcp-server"
lifecycle: spec-anchored
tags: "mcp, api, server, tools, cross-engine, query"
issue_number: 0
depends_on: [SPEC-DB-003, SPEC-API-002]
tier: M
---

## HISTORY

### v0.1.0 (2026-12-10)

- 최초 작성 (draft). `SPEC-DB-003/spec.md` §6 "Out of Scope — MCP 도구 노출(예: `execute_cross_engine_query`)"과 `SPEC-DB-003/plan.md` §2.1(core-vs-MCP 노출 범위 결정)에서 "본 SPEC의 core API가 안정화된 뒤, 별도의 후속 SPEC(가칭 `SPEC-API-004` 또는 그 이상 번호)에서 다루는 것을 권장"이라고 명시적으로 이양한 항목을 구현 대상으로 삼는다.
- `SPEC-DB-003`, `SPEC-API-002` 모두 `status: completed`인 상태에서 작성 시작. 선행 SPEC의 `Connector`/`executeCrossEngineQuery`/`ConnectionRegistry` 인터페이스를 그대로 재사용하며 재정의하지 않는다.
- 작성자: ircp
- 상태: draft — 아직 코드 구현 없음.

---

## 1. 개요 (Overview)

`SPEC-DB-003`은 `packages/core`에 `executeCrossEngineQuery(subqueries, join)` 함수를 추가해, 이미 분해된 두 개의 엔진별 네이티브 SQL 하위 질의를 동시에 실행하고 애플리케이션 레벨에서 병합(join-key 타입 호환성 검증 + 값 정규화 + inner/left 병합)하는 **코어 라이브러리 기능**을 완성했다. 그러나 이 기능은 `packages/mcp-server`에 노출되지 않았다 — `SPEC-API-002`가 정의한 MVP는 AI 클라이언트가 `execute_read_query`를 두 번 호출해 결과를 **직접** 조합하는 방식에 여전히 의존한다.

본 SPEC은 그 공백을 채운다: `executeCrossEngineQuery`를 새 MCP 도구(`execute_cross_engine_query`)로 노출하여, AI 클라이언트가 한 번의 도구 호출로 이종 엔진 교차 질의 병합 결과를 받을 수 있게 한다. 이 SPEC은 **순수 노출(exposure) 레이어**다 — join-key 호환성 검증, 값 정규화, 병합 알고리즘, partial failure 처리는 모두 `SPEC-DB-003`의 `executeCrossEngineQuery`가 이미 구현했으며, 본 SPEC은 그 로직을 재구현하지 않고 그대로 위임한다(`SPEC-API-002/spec.md` §5 재사용 원칙과 동일한 원칙 적용).

## 2. 용어 정의 (Glossary)

| 용어 | 정의 |
|---|---|
| Subquery (MCP 입력) | `connectionId` + 네이티브 SQL + join key 지정(`joinKeyColumn`, `joinKeySource`)으로 구성된, 이 도구의 입력 단위. `SPEC-DB-003`의 `CrossEngineSubquery`와 달리 `Connector` 인스턴스가 아니라 **문자열 `connectionId`**를 받는다(§3 설계 결정 참조) |
| connectionId → Connector 해석 | `SPEC-API-002`의 `ConnectionRegistry.resolveConnector(connectionId)`를 호출해 문자열 식별자를 이미 연결된 `Connector` 인스턴스로 변환하는 절차. 기존 3개 도구(`list_connections`/`introspect_schema`/`execute_read_query`)가 이미 사용하는 패턴을 그대로 재사용한다 |
| 연결 해석 실패 (connection resolution failure) | 두 `connectionId` 중 하나 이상이 `ConnectionRegistry`에 등록되지 않았거나(`not_found`) 연결 자체가 실패한(`error`) 상태. `SPEC-DB-003`의 `CrossEngineError`(`subquery_failed` 등 — 이미 연결된 커넥터로 **질의를 실행한 뒤** 발생하는 실패)와는 구별되는, 이 MCP 레이어 고유의 실패 유형이다 |
| 위임 전용 래퍼 (thin delegating wrapper) | 입력을 `SPEC-DB-003`의 함수 시그니처로 변환하고, 그 반환값을 MCP 출력 스키마로 변환하는 것 외에 어떠한 비즈니스 로직도 포함하지 않는 코드 |

## 3. 범위 (In Scope) 요약 및 설계 결정

- `packages/mcp-server`에 새 MCP 도구 `execute_cross_engine_query`를 추가 — 정확히 2개의 `connectionId` 기반 하위 질의와 1개의 join 사양을 입력으로 받는다
- 각 하위 질의의 `connectionId`를 `ConnectionRegistry.resolveConnector()`로 해석하여 `Connector` 인스턴스를 얻은 뒤, `SPEC-DB-003`의 `executeCrossEngineQuery(subqueries, join)`에 그대로 위임
- `executeCrossEngineQuery`가 반환하는 `CrossEngineQueryResult`/`CrossEngineError`를 schema-validated MCP 출력으로 그대로 전달(변형 없음)
- 연결 해석 실패(두 `connectionId` 중 하나라도 해석 불가)를 `executeCrossEngineQuery` 호출 **이전에** 감지하여 구조화된 에러로 반환
- 호출이 끝나면(성공/실패 불문) 해석에 성공한 모든 커넥터를 `disconnect()` — 기존 3개 도구와 동일한 수명 관리 패턴

### 3.1 설계 결정 — connectionId 해석 책임은 이 MCP 도구가 그대로 수행한다 (강제된 결정)

**결정: 이 도구는 `ConnectionRegistry`를 재사용하여 `connectionId → Connector` 해석을 스스로 수행한다. 호출자가 이미 해석된 `Connector` 인스턴스를 넘겨주는 경로는 제공하지 않는다.**

근거 — 이것은 선호(preference)가 아니라 **프로토콜 제약에 의해 강제된** 결정이다:

1. **MCP 와이어 프로토콜 제약**: MCP 도구의 입력은 Zod/JSON-Schema로 검증되는 직렬화 가능한 값이어야 한다. `SPEC-DB-003`의 `CrossEngineSubquery.connector`는 살아있는 `Connector` 인스턴스(메서드를 가진 JS 객체)이며, 이는 JSON으로 직렬화할 수 없고 MCP 클라이언트↔서버 경계를 넘어 전달될 수 없다. 따라서 "호출자가 이미 연결된 Connector를 넘긴다"는 경로는 애초에 불가능하며, 이 도구가 받을 수 있는 유일한 식별자는 문자열 `connectionId`다.
2. **기존 3개 도구와의 일관성**: `list_connections`/`introspect_schema`/`execute_read_query` 모두 동일한 `ConnectionRegistry.resolveConnector(connectionId)` 패턴을 사용한다(`packages/mcp-server/src/tools/*.ts`, `packages/mcp-server/src/registry/ConnectionRegistry.ts`). 이 패턴을 재사용하면 AI 클라이언트가 이미 알고 있는 `connectionId` 개념을 그대로 사용할 수 있고, 새로운 연결 식별 방식을 추가로 학습할 필요가 없다.
3. **계층 분리 유지**: `packages/core`(`SPEC-DB-001`, `SPEC-DB-003`)는 `connectionId`/`registry` 개념을 전혀 알지 못하며(`SPEC-DB-003/plan.md` §2.2에 명시적으로 기록됨), 이 경계를 깨고 core 레이어에 registry 개념을 주입하는 것은 레이어링 원칙을 위반한다. connectionId 해석은 전적으로 `packages/mcp-server` 레이어(이 SPEC)의 책임으로 유지된다.

결론: 도구 핸들러는 (a) 두 `connectionId`를 `ConnectionRegistry.resolveConnector()`로 병렬 해석 → (b) 해석 실패 시 구조화된 에러 반환(core 호출 없음) → (c) 두 해석이 모두 성공하면 `CrossEngineSubquery` 2개를 구성해 `executeCrossEngineQuery`에 위임 → (d) 완료 후(성공/실패 불문) 해석에 성공한 모든 커넥터를 `disconnect()`.

## 4. EARS 요구사항 (Requirements)

### 4.1 Ubiquitous Requirements (상시 요구사항)

- **REQ-001**: THE SYSTEM SHALL provide an MCP tool `execute_cross_engine_query` with a schema-validated input/output contract accepting exactly two `connectionId`-paired subqueries (each carrying `connectionId`, native SQL, and a join-key specification mirroring `SPEC-DB-003`'s `JoinKeySpec`) plus a join specification mirroring `SPEC-DB-003`'s `JoinSpec`.
- **REQ-002**: THE SYSTEM SHALL resolve each subquery's `connectionId` to a connected `Connector` instance via the existing `ConnectionRegistry` (`SPEC-API-002`), using the same `resolveConnector()` pattern already used by `list_connections`/`introspect_schema`/`execute_read_query`.

### 4.2 Event-driven Requirements (이벤트 기반 요구사항)

- **REQ-003**: WHEN both subqueries' `connectionId` values resolve successfully, THE SYSTEM SHALL construct two `CrossEngineSubquery` values from the resolved connectors and the caller-supplied SQL/join-key fields, and invoke `packages/core`'s `executeCrossEngineQuery` (`SPEC-DB-003`) with those values and the caller-supplied join specification.
- **REQ-004**: WHEN `executeCrossEngineQuery` returns a `CrossEngineQueryResult`, THE SYSTEM SHALL return it as the tool's structured "ok" output, carrying the namespaced columns, rows, and (when present) diagnostics unchanged from core's return value.
- **REQ-005**: WHEN `executeCrossEngineQuery` returns a `CrossEngineError`, THE SYSTEM SHALL return the tool's structured "error" output carrying that error unmodified.
- **REQ-006**: WHEN either subquery's `connectionId` fails to resolve (not registered, or a connector error during resolution), THE SYSTEM SHALL return a structured error identifying which side (left or right) failed to resolve, without invoking `executeCrossEngineQuery`.
- **REQ-007**: WHEN the tool call completes — whether via a core result, a core error, or a connection-resolution failure — THE SYSTEM SHALL disconnect every connector that was successfully resolved during that call.

### 4.3 Unwanted Requirements (금지 요구사항)

- **REQ-008**: THE SYSTEM SHALL NOT reimplement any join-key compatibility check, value normalization, merge algorithm, or partial-failure logic that `packages/core`'s `executeCrossEngineQuery` already performs (`SPEC-DB-003`) — this tool SHALL contain only input/output mapping and connectionId resolution.
- **REQ-009**: THE SYSTEM SHALL NOT accept a request carrying a number of subqueries other than exactly two.
- **REQ-010**: THE SYSTEM SHALL NOT expose any DDL/DML-capable tool in this SPEC's tool surface, and SHALL NOT bypass the read-only boundary each connector's `executeReadQuery` already enforces (`SPEC-DB-001` REQ-009, propagated unchanged through `SPEC-DB-003` REQ-015).
- **REQ-011**: THE SYSTEM SHALL NOT include raw credentials (passwords, API keys) in any tool response payload (consistent with `SPEC-API-002` REQ-007).
- **REQ-012**: THE SYSTEM SHALL NOT accept or process a `Connector` instance directly as tool input — every subquery's connection reference SHALL be a `connectionId` string resolved via `ConnectionRegistry` (§3.1).

## 5. 비기능 요구사항 및 제약 (Non-Functional Requirements / Constraints)

- **재사용 원칙**: `packages/core`의 `executeCrossEngineQuery`/`CrossEngineSubquery`/`JoinSpec`/`CrossEngineQueryResult`/`CrossEngineError`(`SPEC-DB-003`)와 `packages/mcp-server`의 `ConnectionRegistry`/`resolveConnector`(`SPEC-API-002`)를 그대로 import하여 재사용하며, 어느 쪽도 재정의하지 않는다.
- **SDK**: 기존 3개 도구와 동일하게 `@modelcontextprotocol/sdk`의 `McpServer.registerTool` + Zod 스키마를 사용(`tech.md` §1, `SPEC-API-002/spec.md` §5).
- **입력 검증**: 입력 스키마는 `subqueries`를 길이 2의 튜플로 강제한다(REQ-009의 스키마 레벨 구현).
- **수명 관리**: 해석에 성공한 커넥터는 호출 결과(성공/core 에러/해석 실패)와 무관하게 반드시 `disconnect()`된다(REQ-007) — 기존 3개 도구가 각자 `finally` 블록에서 수행하는 패턴과 동일.
- **동시성**: 두 `connectionId` 해석은 `executeCrossEngineQuery`가 이미 두 하위 질의를 동시 실행하는 것과 동일한 이유로 병렬로 수행한다(불필요한 직렬 대기 방지).

## 6. 범위 제외 (Out of Scope / What NOT to Build)

다음 항목은 이 SPEC의 범위에서 명시적으로 제외한다 (out of scope).

### Out of Scope — 쓰기 가능 도구 및 승인/롤백 플로우

- DDL/DML을 실행하는 MCP 도구, 쓰기 승인 UI/흐름은 이 SPEC에 포함하지 않는다(`SPEC-DB-001/spec.md` §6, `SPEC-API-002/spec.md` §6 결정 유지).

### Out of Scope — GUI

- 데스크톱/웹 여부가 미확정인 독립 실행 GUI는 이 SPEC의 범위가 아니다(`SPEC-API-002/spec.md` §6 결정 유지).

### Out of Scope — SPEC-DB-003 로직의 재구현

- Join-key 타입 호환성 검증, family별 값 정규화, inner/left 병합 알고리즘, partial failure 판정은 `SPEC-DB-003`의 `executeCrossEngineQuery`가 이미 구현했다. 이 SPEC은 그 로직을 호출(위임)만 하며, 어떤 형태로도 재구현하거나 자체 로직을 추가하지 않는다(REQ-008).

### Out of Scope — N>2 엔진 동시 조인

- `SPEC-DB-003`의 MVP가 정확히 2개 커넥터 조합(2-way join)만 지원하므로, 이 MCP 노출 역시 정확히 2개의 하위 질의만 받는다. 3개 이상의 엔진을 동시에 조인하는 MCP 도구는 이 SPEC의 범위가 아니다(`SPEC-DB-003/spec.md` §6 결정 유지, REQ-009).

### Out of Scope — 자연어 → 하위 질의 분해

- 자연어 질의를 엔진별 네이티브 SQL 하위 질의로 분해하는 로직은 포함하지 않는다. 이 책임은 AI 클라이언트에 위임된 채 유지된다(`SPEC-API-002/spec.md` §6, `SPEC-DB-003/spec.md` §6 결정 유지).

### Out of Scope — 결과 페이지네이션/스트리밍

- 대규모 병합 결과에 대한 페이지네이션, 스트리밍, 응답 크기 제한 정책은 이 SPEC에서 다루지 않는다. 기존 `execute_read_query`와 동일하게 전체 결과를 한 번에 반환하는 MVP 수준을 유지한다.

## 7. 의존성 (Dependencies)

- **`SPEC-DB-003` (필수 선행, 완료됨)** — `executeCrossEngineQuery`/`CrossEngineSubquery`/`JoinSpec`/`JoinKeySpec`/`CrossEngineQueryResult`/`CrossEngineError`를 그대로 소비한다. 재정의하지 않는다. `SPEC-DB-003/spec.md` §6과 `plan.md` §2.1이 이 SPEC을 명시적인 후속 과제로 지칭했다.
- **`SPEC-API-002` (필수 선행, 완료됨)** — `ConnectionRegistry`/`resolveConnector`/기존 3개 도구의 Zod 스키마 및 등록 패턴을 그대로 재사용한다. 재정의하지 않는다.

## 8. 참고 문서 (References)

- `SPEC-DB-003/spec.md` §6 "Out of Scope — MCP 도구 노출(예: `execute_cross_engine_query`)"
- `SPEC-DB-003/plan.md` §2.1 "core-vs-MCP 노출 범위 결정" (이 SPEC을 "가칭 `SPEC-API-004`"로 명시적으로 지칭)
- `SPEC-API-002/spec.md` §5 재사용 원칙, §6 "Out of Scope — 서버 사이드 cross-engine 질의 오케스트레이션/집계"
- `packages/core/src/cross-engine/{types,executeCrossEngineQuery}.ts`
- `packages/mcp-server/src/tools/execute-read-query.ts`, `packages/mcp-server/src/server.ts`, `packages/mcp-server/src/schemas/connections.ts`, `packages/mcp-server/src/registry/ConnectionRegistry.ts`
