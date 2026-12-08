---
id: SPEC-API-002
title: "MCP 서버 — 스키마 조회 및 읽기 전용 쿼리 실행 도구 노출"
version: "0.1.0"
status: in-progress
created: 2026-12-07
updated: 2026-12-08
author: ircp
priority: P1
phase: "v0.1.0"
module: "packages/mcp-server"
lifecycle: spec-anchored
tier: M
tags: "mcp, api, server, tools, schema, query"
issue_number: 0
depends_on: [SPEC-DB-001]
---

## HISTORY

### v0.1.0 (2026-12-07)

- 최초 작성 (draft). `SPEC-DB-001`(이종 엔진 커넥터 및 공통 스키마 추상화 코어)에 의존. `interview.md` Round 5/8, `product.md` §3.6/§4, `tech.md` §4 결정 사항을 기반으로 SPEC 초안 작성.
- 작성자: ircp
- 상태: draft — 아직 코드 구현 없음. **구현 착수는 SPEC-DB-001 완료 이후로 제한됨** (§7, `plan.md` §0 참조)
- **plan-audit 리뷰 반영 (iteration 1, 동일 일자)**: `.moai/reports/plan-audit/SPEC-API-002-review-1.md`의 D1/D2/D3(blocking) 및 D5(optional) 결함을 수정.
  - D1: REQ-008의 "SHOULD" + 클라이언트-옵션 프레이밍을 GEARS 규격의 "SHALL" + 서버 측 capability-gate 프레이밍으로 재작성.
  - D2: REQ-001(도구 등록 + 스키마 검증)에 대응하는 AC-008을 `acceptance.md`에 추가.
  - D3: frontmatter에 `tier: M`을 명시하여 Tier 입력 계약 모호성 해소 (전달된 3-파일 아티팩트 세트와 일치).
  - D5: REQ-001의 "Zod-defined" 표현을 라이브러리 비의존적인 "schema-validated"로 수정 (라이브러리 명은 §5 NFR에 유지).

---

## 1. 개요 (Overview)

`SPEC-DB-001`이 정의한 `Connector` 코어 레이어를 MCP(Model Context Protocol) 서버로 외부에 노출하여, Claude Desktop 등 AI 클라이언트가 DBMind의 DB 연결 기능을 바로 사용할 수 있게 한다(`product.md` §3.6, 결정됨). 이 SPEC은 DBMind의 **첫 번째로 시연 가능한(demonstrable) 외부 표면**이다 — SPEC-DB-001만으로는 내부 라이브러리에 불과하지만, 이 SPEC이 완료되면 실제 AI 클라이언트에서 DBMind 기능을 체험할 수 있다.

**중요**: 이 SPEC은 `SPEC-DB-001`의 `Connector` 인터페이스가 구현되고 안정화되기 전에는 구현에 착수할 수 없다 (§7 의존성, `plan.md` §0 참조).

## 2. 용어 정의 (Glossary)

| 용어 | 정의 |
|---|---|
| MCP (Model Context Protocol) | AI 클라이언트가 외부 도구/리소스를 표준화된 방식으로 호출할 수 있게 하는 프로토콜 |
| `McpServer` | `@modelcontextprotocol/sdk`가 제공하는 MCP 서버 클래스 |
| `registerTool` | `McpServer`에 하나의 도구(tool)를 이름/스키마/핸들러와 함께 등록하는 API |
| Zod | TypeScript용 스키마 검증 라이브러리 — 도구의 입력/출력 타입을 런타임에 검증 |
| connectionId | `SPEC-DB-001`의 연결 설정(config)을 식별하는 식별자. 이 SPEC의 모든 도구가 입력으로 받는다 |

## 3. 범위 (In Scope) 요약

- MCP 도구 3개 최소 노출: `list_connections`, `introspect_schema(connectionId)`, `execute_read_query(connectionId, sql)`
- 각 도구의 입력/출력은 Zod로 정의된 스키마를 가진다
- 모든 도구는 `SPEC-DB-001`의 core 계층을 호출(위임)하며, 그 로직을 재구현하지 않는다

## 4. EARS 요구사항 (Requirements)

### 4.1 Ubiquitous Requirements (상시 요구사항)

- **REQ-001**: THE SYSTEM SHALL provide an MCP server registering one tool per core capability (list connections, introspect schema, execute read query), each with a schema-validated input/output contract.

### 4.2 Event-driven Requirements (이벤트 기반 요구사항)

- **REQ-002**: WHEN an MCP client invokes `introspect_schema` with a valid connection id, THE SYSTEM SHALL return the common-IR schema produced by `SPEC-DB-001`'s core layer, without reimplementing introspection logic.
- **REQ-003**: WHEN an MCP client invokes `execute_read_query` with a connection id and native SQL, THE SYSTEM SHALL delegate to the matching connector and return normalized results, or a structured error if rejected.
- **REQ-004**: WHEN an MCP client requests `list_connections`, THE SYSTEM SHALL return configured connections (engine type included) without exposing raw credentials.

### 4.3 State-driven Requirements (상태 기반 요구사항)

- **REQ-005**: WHILE no connections are configured, THE SYSTEM SHALL return an empty well-formed connection list rather than an error.

### 4.4 Unwanted Requirements (금지 요구사항)

- **REQ-006**: THE SYSTEM SHALL NOT expose any DDL/DML-capable tool in this SPEC's tool surface.
- **REQ-007**: THE SYSTEM SHALL NOT include raw credentials (passwords, API keys) in any tool response payload.

### 4.5 Where Requirements (조건부 게이트 요구사항)

- **REQ-008**: WHERE the server is configured with resource-subscription support enabled, THE SYSTEM SHALL expose schema-change notifications as a resource (stretch).

## 5. 비기능 요구사항 및 제약 (Non-Functional Requirements / Constraints)

- **재사용 원칙**: `SPEC-DB-001`의 core 계층 로직을 그대로 위임 호출하며, 중복 구현을 금지한다.
- **SDK**: `@modelcontextprotocol/sdk`의 `McpServer` + `registerTool` 사용 (`tech.md` §1).
- **입력 검증**: 모든 도구 입력은 Zod 스키마로 검증한다.
- **보안**: 자격증명/비밀 정보가 어떤 도구 응답에도 노출되지 않아야 한다 (REQ-007).

## 6. 범위 제외 (Out of Scope / What NOT to Build)

다음 항목은 이 SPEC의 범위에서 명시적으로 제외한다 (out of scope).

### Out of Scope — 쓰기 도구 및 승인 플로우

- DDL/DML을 실행하는 MCP 도구, 쓰기 승인 UI/흐름은 이 SPEC의 도구 세트(tool set)에 포함하지 않는다.

### Out of Scope — 서버 사이드 cross-engine 질의 오케스트레이션/집계

- MVP는 AI 클라이언트가 `execute_read_query`를 두 번 호출해 직접 결과를 조합하는 방식에 의존한다.
- 서버 사이드 분해/집계 로직은 추후 `SPEC-DB-003`으로 승격될 수 있다.

### Out of Scope — 독립 실행 GUI

- 데스크톱/웹 여부가 미확정인 독립 실행 GUI는 별도 SPEC 대상이다.

## 7. 의존성 (Dependencies)

- **`SPEC-DB-001` (필수 선행, 완료 전 착수 불가)** — 이 SPEC의 모든 MCP 도구는 `SPEC-DB-001`의 `Connector` 인터페이스가 구현되고 **안정화(stable)**되어야 구현을 시작할 수 있다. 상세 체크리스트는 `plan.md` §0 참조.

## 8. 참고 문서 (References)

- `.moai/project/product.md` §3.6, §4
- `.moai/project/structure.md` §2, §3
- `.moai/project/tech.md` §1, §4
- `SPEC-DB-001/spec.md` (의존 대상)
