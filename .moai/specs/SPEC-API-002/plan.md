# SPEC-API-002 구현 계획 (plan.md)

> 연관 문서: `spec.md` (요구사항), `acceptance.md` (인수 기준), `spec-compact.md` (압축 발췌)

## 0. 선행 조건 (중요 — 반드시 먼저 읽을 것)

**[HARD] 이 SPEC의 구현은 `SPEC-DB-001`의 `Connector` 인터페이스가 구현되고 안정화(stable)되기 전에는 시작할 수 없다.**

이 SPEC의 모든 MCP 도구(`list_connections`, `introspect_schema`, `execute_read_query`)는 `SPEC-DB-001`의 core 계층(`Connector` interface, 공통 IR, `executeReadQuery`의 read-only 경계)을 그대로 호출(위임)하는 구조이며, 그 로직을 재구현하지 않는다(`spec.md` §5 재사용 원칙). 따라서:

- `SPEC-DB-001`의 M1~M6 (Connector 인터페이스, 양쪽 adapter 구현, 구조화된 에러 처리)가 완료되지 않은 상태에서 이 SPEC의 구현에 착수하면, 인터페이스 변경에 따른 전면 재작업 위험이 크다.
- **구현 착수 전 체크리스트**:
  1. `SPEC-DB-001`의 `status`가 최소 `implemented` 이상인지 확인
  2. `SPEC-DB-001`의 `Connector` 인터페이스 시그니처가 freeze되어 더 이상 변경되지 않는지 확인
  3. `SPEC-DB-001`의 `introspectSchema`가 반환하는 공통 IR 구조가 안정적인지 확인
- 위 세 조건 중 하나라도 미충족이면 이 SPEC의 M1 착수를 보류한다.

## 1. 배경 및 목표

DBMind 첫 번째 시연 가능한 외부 표면(MCP 서버)을 만들어, SPEC-DB-001의 내부 core 레이어를 실제 AI 클라이언트(Claude Desktop 등)에서 사용 가능하게 한다.

## 2. 핵심 설계 결정 (변경 가능성 높은 순서로 정렬)

### 2.1 MCP 도구 입력/출력 Zod 스키마 설계 — 변경 영향도: 높음

- `list_connections` / `introspect_schema` / `execute_read_query` 각각의 입력/출력 스키마를 정의한다.
- 영향 범위: 이 스키마가 freeze된 이후 외부 AI 클라이언트(Claude Desktop 등)가 여기에 의존하게 되므로, 추후 변경 시 하위 호환성 이슈가 발생한다. 가장 먼저, 가장 신중하게 결정해야 한다.

### 2.2 `connectionId` 식별자 설계 — 변경 영향도: 높음

- 연결을 어떻게 식별할지 (`SPEC-DB-001`의 `CredentialStore`/연결 설정과의 매핑 방식).
- 영향 범위: 모든 도구가 `connectionId`를 입력으로 받으므로, 식별자 포맷/발급 방식의 변경은 전체 API 표면에 영향을 준다.

### 2.3 자격증명 비노출 보장 메커니즘 — 변경 영향도: 중간

- `list_connections` 응답에서 엔진 타입 등 메타데이터는 노출하되, credential 필드는 원천적으로 직렬화 대상에서 제외하는 방법(응답 전용 DTO 분리 등).
- 보안 요구사항(REQ-007)과 직결된 결정.

## 3. 마일스톤 (Priority 기반, 시간 추정 없음)

- **M0** (Priority High, 선행 조건): `SPEC-DB-001` `Connector` 인터페이스 stable 확인 (§0 체크리스트)
- **M1** (Priority High): `McpServer` 부트스트랩 및 서버 엔트리포인트 구성
- **M2** (Priority High): `list_connections` 도구 — Zod 스키마 + `SPEC-DB-001` `CredentialStore` 위임 호출
- **M3** (Priority High): `introspect_schema(connectionId)` 도구 — `SPEC-DB-001` `introspectSchema` 위임
- **M4** (Priority High): `execute_read_query(connectionId, sql)` 도구 — `SPEC-DB-001` `executeReadQuery` 위임, 구조화된 에러 전달
- **M5** (Priority Medium): 자격증명 비노출 검증 (응답 DTO/직렬화 레이어)
- **M6** (Priority Low, Optional/stretch): 리소스 구독 기반 스키마 변경 알림
- **M7** (Priority Medium, 기계적 작업 — 마지막 배치): MCP 클라이언트(Claude Desktop 등) 수동 통합 테스트, 단위 테스트 작성

## 4. 기술 스택 세부사항

- `@modelcontextprotocol/sdk` — `McpServer`, `registerTool(name, config, handler)`
- Zod — 입력/출력 스키마 검증
- `SPEC-DB-001`의 `packages/core`를 의존성으로 import (재구현 금지)

## 5. 위험 분석 및 완화책 (Risk Analysis & Mitigation)

| 위험 | 영향 | 완화책 |
|---|---|---|
| `SPEC-DB-001`의 `Connector` 인터페이스가 이 SPEC 구현 중간에 변경됨 | 도구 핸들러 전면 재작업 | §0 선행 조건 체크리스트 준수, `SPEC-DB-001` status 확인 후 착수 |
| Zod 스키마가 너무 느슨하게 설계되어 잘못된 입력이 core 계층까지 전달됨 | 런타임 에러 또는 예기치 못한 동작 | 각 도구 입력에 대해 엄격한 Zod 스키마(필수 필드, 타입, 포맷) 작성 및 테스트 |
| `execute_read_query` 응답 에러 메시지에 민감 정보(내부 서버 경로, 스택 트레이스 등)가 노출됨 | 정보 노출 보안 위험 | 에러 응답을 구조화된 안전한 포맷으로 변환, 원본 스택 트레이스는 서버 로그에만 기록 |
| MCP 클라이언트(Claude Desktop 등) 호환성 문제 | 실제 사용 시 연동 실패 | 공식 TypeScript SDK 문서 기준 구현, 최소 1개 실제 클라이언트로 수동 통합 테스트 |

## 6. 작업 분해 구조 (Task Decomposition) — 기계적 배치 목록

- `packages/mcp-server/src/server.ts` — 엔트리포인트
- `packages/mcp-server/src/tools/list-connections.ts`
- `packages/mcp-server/src/tools/introspect-schema.ts`
- `packages/mcp-server/src/tools/execute-read-query.ts`
- `packages/mcp-server/src/schemas/` — Zod 스키마 정의

## 7. 참고 / 연관 SPEC

- `SPEC-DB-001` (필수 선행 의존성 — §0 참조)
- `SPEC-DB-003` (미생성, 로드맵): 서버 사이드 cross-engine 오케스트레이션으로 승격될 수 있는 후보 (`spec.md` §6)
