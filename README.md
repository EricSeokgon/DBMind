# DBMind

[![version](https://img.shields.io/github/package-json/v/EricSeokgon/DBMind?label=version&color=blue)](https://github.com/EricSeokgon/DBMind/blob/main/package.json)
[![CI](https://github.com/EricSeokgon/DBMind/actions/workflows/ci.yml/badge.svg)](https://github.com/EricSeokgon/DBMind/actions/workflows/ci.yml)
[![stars](https://img.shields.io/github/stars/EricSeokgon/DBMind?style=flat)](https://github.com/EricSeokgon/DBMind/stargazers)
[![license](https://img.shields.io/github/license/EricSeokgon/DBMind?color=green)](https://github.com/EricSeokgon/DBMind/blob/main/LICENSE)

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

- **`packages/mcp-server`** (`@dbmind/mcp-server`) — `@modelcontextprotocol/sdk` 기반 MCP 도구 4개:
  - `list_connections` — 등록된 연결 목록 조회 (자격증명 미노출)
  - `introspect_schema(connectionId)` — 공통 IR 스키마 조회
  - `execute_read_query(connectionId, sql)` — 읽기 전용 SQL 실행 (DDL/DML 거부)
  - `execute_cross_engine_query(subqueries, join)` — 정확히 2개의 `connectionId` 기반 하위 질의와 join 사양을 받아, 이종 엔진 교차 질의 병합 결과를 한 번의 도구 호출로 반환 (`SPEC-API-004`)

### 이종 엔진 교차 질의 — Cross-Engine Query (`SPEC-DB-003`, `SPEC-API-004`)

이미 분해된 Oracle/PostgreSQL 각각의 네이티브 SQL 하위 질의와 join 사양을 입력으로 받아, 두 엔진을 동시에 조회하고 애플리케이션 레벨에서 병합(inner/left)하는 기능이 **코어 라이브러리**와 **MCP 도구** 양쪽에서 구현되어 있습니다.

- **`packages/core/src/cross-engine`** — `executeCrossEngineQuery(subqueries, join)`: 두 하위 질의 동시 실행, join-key 타입 호환성 사전 검증(불일치 시 실행 전 거부), 드라이버별 값 표현 차이 정규화, partial failure 명시적 보고 (`SPEC-DB-003`).
- **`execute_cross_engine_query` MCP 도구** — 위 코어 함수를 그대로 위임하는 입력/출력 변환 레이어로, AI 클라이언트가 MCP를 통해 직접 호출할 수 있습니다(`SPEC-API-004`). 자연어→하위 질의 분해는 여전히 AI 클라이언트에 위임됩니다.

이 코어 레이어와 MCP 서버는 향후 GUI가 공유할 단일 기반이 됩니다. 쓰기 작업(DDL/DML), 자연어→SQL 변환은 이 단계의 범위가 아니며, 추후 별도 SPEC에서 다룹니다.

## 개발

```bash
npm install
npm run lint
npx vitest run --coverage
```

모노레포는 npm workspaces(`packages/*`)로 구성되어 있고, TypeScript strict 모드와 vitest를 사용합니다.

## 라이선스

(미정)
