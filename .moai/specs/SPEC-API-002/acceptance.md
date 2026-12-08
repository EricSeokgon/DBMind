# SPEC-API-002 인수 기준 (acceptance.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-008), `plan.md` (구현 계획, §0 선행 조건 포함)

## 1. Given-When-Then 시나리오 (정상 경로, 최소 2개 이상)

### AC-001: `introspect_schema` 도구 — 유효한 connectionId

- **Given**: `SPEC-DB-001` core 계층에 등록된 유효한 `connectionId`가 주어졌을 때
- **When**: MCP 클라이언트가 `introspect_schema(connectionId)`를 호출하면
- **Then**: `SPEC-DB-001`의 `introspectSchema()`가 반환하는 공통 IR 스키마가 재구현 없이 그대로 위임되어 반환된다. (REQ-002)

### AC-002: `execute_read_query` 도구 — 정상 SELECT 쿼리

- **Given**: 유효한 `connectionId`와 올바른 네이티브 SELECT SQL 문이 주어졌을 때
- **When**: MCP 클라이언트가 `execute_read_query(connectionId, sql)`을 호출하면
- **Then**: 일치하는 connector로 위임되어 실행되고, 정규화된 결과가 반환된다. (REQ-003)

### AC-003: `list_connections` 도구 — 등록된 연결 목록

- **Given**: 하나 이상의 연결이 설정되어 있을 때
- **When**: MCP 클라이언트가 `list_connections`를 호출하면
- **Then**: 각 연결의 엔진 타입을 포함한 목록이 반환되고, 응답 payload 어디에도 raw 자격증명(비밀번호, API 키 등)이 포함되지 않는다. (REQ-004, REQ-007)

## 2. 엣지 케이스 시나리오 (Edge Cases)

### AC-004: 연결 없음 상태

- **Given**: 아직 어떤 연결도 설정되지 않은 초기 상태가 주어졌을 때
- **When**: MCP 클라이언트가 `list_connections`를 호출하면
- **Then**: 에러가 아니라 빈 배열(`[]`)의 well-formed 응답이 반환된다. (REQ-005)

### AC-005: `execute_read_query` — DDL/DML 거부

- **Given**: 유효한 `connectionId`와 DDL/DML 문(예: `DROP TABLE`)이 주어졌을 때
- **When**: MCP 클라이언트가 `execute_read_query(connectionId, sql)`을 호출하면
- **Then**: 쿼리가 실행되지 않고 구조화된 에러(read-only 경계 위반)가 반환된다. (REQ-006, `SPEC-DB-001` REQ-009와 일치)

### AC-006: 존재하지 않는 connectionId

- **Given**: 등록되지 않은 `connectionId`가 주어졌을 때
- **When**: `introspect_schema` 또는 `execute_read_query`가 호출되면
- **Then**: 처리되지 않은 예외가 아니라 구조화된 "연결을 찾을 수 없음" 에러가 반환된다. (REQ-002, REQ-003 경계 사례)

### AC-007 (Optional 기능): 리소스 구독 — 스키마 변경 알림

- **Given**: 서버가 리소스 구독 지원이 활성화된 상태로 설정되어 있는 경우
- **When**: 기반 스키마가 변경되면
- **Then**: 리소스 알림이 클라이언트에 전달된다 (stretch 기능, MVP 필수 아님). (REQ-008)

### AC-008: MCP 서버 부트스트랩 — 도구 등록 및 스키마 검증

- **Given**: 새로 부트스트랩된 `McpServer` 인스턴스가 주어졌을 때
- **When**: 서버가 시작되면
- **Then**: 정확히 3개의 도구(`list_connections`, `introspect_schema`, `execute_read_query`)가 각각 입력/출력 스키마 검증과 함께 등록된다. (REQ-001)

## 3. 품질 게이트 기준 (Quality Gate Criteria)

- 테스트 커버리지: 85% 이상
- Zod 스키마 검증 테스트: 모든 도구의 정상/비정상 입력 케이스 포함
- 보안 스캔: 응답 payload에 자격증명 패턴이 포함되지 않는지 검증하는 테스트 존재 (AC-003 대응)
- 최소 1개 실제 MCP 클라이언트(Claude Desktop/Cursor/VS Code 중 1개)와의 수동 통합 테스트 결과 기록
- **선행 조건 검증**: `SPEC-DB-001`이 `implemented` 이상 상태인지 확인하는 기록이 `progress.md`에 남아있음 (`plan.md` §0)

## 4. Definition of Done

- [ ] `list_connections`, `introspect_schema`, `execute_read_query` 3개 도구가 `McpServer.registerTool`로 등록됨
- [ ] 각 도구의 입력/출력이 Zod 스키마로 검증됨
- [ ] `SPEC-DB-001` core 계층 로직이 재구현 없이 위임 호출됨 (코드 리뷰로 확인)
- [ ] AC-001~AC-006, AC-008 전체 통과
- [ ] 자격증명이 어떤 도구 응답에도 노출되지 않음 (AC-003)
- [ ] 최소 1개 실제 MCP 클라이언트와의 수동 통합 테스트 완료
