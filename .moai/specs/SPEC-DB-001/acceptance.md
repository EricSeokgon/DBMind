# SPEC-DB-001 인수 기준 (acceptance.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-010), `plan.md` (구현 계획)

## 1. Given-When-Then 시나리오 (정상 경로, 최소 2개 이상)

### AC-001: PostgreSQL 연결 성공

- **Given**: 유효한 PostgreSQL 연결 파라미터(host/port/user/password/database)가 주어졌을 때
- **When**: PostgreSQL adapter의 `connect()`가 호출되면
- **Then**: 사전에 정의된 bounded timeout 내에 연결이 성공하고, 연결 상태가 "connected"로 확인된다. (REQ-004)

### AC-002: Oracle 연결 성공 (Thin mode)

- **Given**: 유효한 Oracle 연결 파라미터가 주어졌을 때
- **When**: Oracle adapter의 `connect()`가 호출되면 (Thin mode, Instant Client 불필요)
- **Then**: bounded timeout 내에 연결이 성공하고, 연결 상태가 "connected"로 확인된다. (REQ-003)

### AC-003: 스키마 introspection — 공통 IR 매핑

- **Given**: 연결된 adapter(Oracle 또는 PostgreSQL)와 대표적인 크기의 스키마(예: 테이블 10~20개, 테이블당 컬럼 5~15개)가 주어졌을 때
- **When**: `introspectSchema()`가 호출되면
- **Then**: 실제 스키마의 테이블/컬럼/타입/PK/FK/인덱스 전체가 공통 IR 구조로 반환되고, 반환 시간이 구현 단계에서 설정된 bounded time(§5 NFR) 내에 완료된다. (REQ-002, REQ-005)

### AC-004: 네이티브 SQL 실행 및 정규화된 결과 반환

- **Given**: 연결된 adapter와 유효한 네이티브 SELECT 문이 주어졌을 때
- **When**: `executeReadQuery(sql)`이 호출되면
- **Then**: 올바른 adapter로 라우팅되어 실행되고, 행/컬럼 결과가 엔진 중립적인 정규화된 형식으로 반환된다. (REQ-006)

## 2. 엣지 케이스 시나리오 (Edge Cases)

### AC-005: 잘못된 자격증명 처리

- **Given**: 잘못된 비밀번호 또는 존재하지 않는 사용자 자격증명이 주어졌을 때
- **When**: `connect()`가 호출되면
- **Then**: 처리되지 않은 예외(unhandled exception)가 아니라 구조화된 연결 에러 상태(예: `{ status: "error", reason: "auth_failed" }` 형태)가 반환된다. (REQ-007)

### AC-006: 호스트 unreachable 처리

- **Given**: 네트워크상 도달할 수 없는 호스트 주소가 주어졌을 때
- **When**: `connect()`가 호출되면
- **Then**: 타임아웃 후 구조화된 연결 에러 상태가 반환되며, 프로세스가 크래시하지 않는다. (REQ-007)

### AC-007: DDL/DML 거부 (read-only 경계)

- **Given**: 연결된 adapter와 DDL/DML 문(예: `DROP TABLE`, `DELETE`, `UPDATE`, `INSERT`)이 주어졌을 때
- **When**: `executeReadQuery(sql)`이 호출되면
- **Then**: 쿼리가 실행되지 않고 read-only 경계 위반 에러가 반환된다. (REQ-009)

### AC-008: 자격증명 평문 저장 금지 검증

- **Given**: 버전 관리되는 모든 파일(소스 코드, 설정 파일, 커밋된 `.env` 템플릿 등)이 주어졌을 때
- **When**: 저장소 전체를 스캔하면
- **Then**: 평문 자격증명(비밀번호, API 키 등) 값이 발견되지 않는다. (REQ-008)

### AC-009 (Optional 기능): 커넥션 풀링 재사용

- **Given**: 드라이버 레벨 커넥션 풀링이 지원되는 환경이 주어졌을 때
- **When**: `executeReadQuery()`가 짧은 시간 내에 반복 호출되면
- **Then**: 매 호출마다 새로운 raw connection을 생성하지 않고 풀링된 연결이 재사용된다 (측정 가능한 connection-open count가 호출 수보다 작다). (REQ-010, SHOULD 수준 — 미충족 시 블로커 아님)

### AC-010: 공통 Connector 인터페이스 구조 검증

- **Given**: Oracle adapter와 PostgreSQL adapter가 모두 구현되어 있을 때
- **When**: 각 adapter가 노출하는 public 타입/메서드 시그니처를 `Connector` 인터페이스 정의에 대해 검사하면
- **Then**: 두 adapter 모두 정확히 `connect` / `disconnect` / `introspectSchema` / `executeReadQuery` 4개의 메서드만 `Connector` 인터페이스로 노출하며, 각 메서드의 매개변수 및 반환 타입이 엔진 중립적(engine-neutral)이다 — 즉 Oracle 전용 타입(예: `oracledb.Connection`)이나 PostgreSQL 전용 타입(예: `pg.Client`)이 공개 시그니처에 직접 노출되지 않는다. (REQ-001)

## 3. 품질 게이트 기준 (Quality Gate Criteria)

- 테스트 커버리지: 85% 이상 (TRUST 5 Tested 기준)
- Lint: ESLint/TypeScript strict 모드에서 경고 0건
- 보안 스캔: 평문 자격증명 패턴 스캔 통과 (AC-008)
- 타입 체크: TypeScript strict 모드 타입 에러 0건
- 통합 테스트: 로컬 PostgreSQL + Oracle XE Docker 환경에서 AC-001~AC-007 전체 통과

## 4. Definition of Done

- [ ] `Connector` 공통 인터페이스 및 공통 IR 타입이 `packages/core`에 정의됨 (AC-010)
- [ ] PostgreSQL adapter가 AC-001, AC-003~AC-007 통과
- [ ] Oracle adapter가 AC-002~AC-007 통과
- [ ] 자격증명이 환경변수 또는 로컬 암호화 저장소로만 관리되며 평문 저장이 없음 (AC-008)
- [ ] 단위/통합 테스트 커버리지 85% 이상
- [ ] 본 SPEC의 Out of Scope 항목(쓰기 작업, cross-engine 질의, NL 처리, MCP, GUI, 추가 엔진)이 구현에 포함되지 않았음을 코드 리뷰로 확인
