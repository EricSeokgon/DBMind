# DBMind

**DBMind**("DB Navigator")는 오픈소스 AI 네이티브 데이터베이스 관리 도구입니다. 여러 종류의 DB 엔진을 동시에 연결하여, 하나의 자연어 질의로 엔진 경계를 가로질러(cross-engine) 데이터를 탐색하는 것을 목표로 합니다. 사용성 모델은 DBeaver류의 범용 DB 관리 GUI에 AI 기능을 결합한 형태를 지향합니다.

> 상태: 초기 개발 단계(early-stage). 아직 GUI와 자연어 질의 처리는 구현되지 않았습니다.

## 지금까지 구현된 것

### Core Connector Layer (`SPEC-DB-001`)

MVP의 첫 단계로, 이종 엔진(Oracle + PostgreSQL)에 대한 공통 커넥터 추상화 코어가 구현되어 있습니다.

- **`packages/core`** (`@dbmind/core`) — 모든 엔진 adapter가 구현하는 공통 `Connector` 인터페이스(`connect`/`disconnect`/`introspectSchema`/`executeReadQuery`), 엔진 중립 스키마 중간 표현(IR), 구조화된 에러 타입, read-only 경계 가드, `CredentialStore` 추상화(환경변수 기본 구현).
- **`packages/connector-postgresql`** (`@dbmind/connector-postgresql`) — PostgreSQL adapter (`pg` 기반).
- **`packages/connector-oracle`** (`@dbmind/connector-oracle`) — Oracle adapter (`oracledb`, Thin mode — Instant Client 설치 불필요).

### MCP 서버 (`SPEC-API-002`)

Core Connector Layer를 MCP(Model Context Protocol) 서버로 외부에 노출하여, Claude Desktop 등 AI 클라이언트가 DBMind 기능을 바로 사용할 수 있습니다 — DBMind의 첫 번째 시연 가능한 외부 표면입니다.

- **`packages/mcp-server`** (`@dbmind/mcp-server`) — `@modelcontextprotocol/sdk` 기반 MCP 도구 3개:
  - `list_connections` — 등록된 연결 목록 조회 (자격증명 미노출)
  - `introspect_schema(connectionId)` — 공통 IR 스키마 조회
  - `execute_read_query(connectionId, sql)` — 읽기 전용 SQL 실행 (DDL/DML 거부)

이 코어 레이어와 MCP 서버는 향후 GUI가 공유할 단일 기반이 됩니다. 쓰기 작업(DDL/DML), 자연어→SQL 변환, 이종 엔진 교차 질의(cross-engine join)는 이 단계의 범위가 아니며, 추후 별도 SPEC에서 다룹니다.

## 개발

```bash
npm install
npm run lint
npx vitest run --coverage
```

모노레포는 npm workspaces(`packages/*`)로 구성되어 있고, TypeScript strict 모드와 vitest를 사용합니다.

## 라이선스

(미정)
