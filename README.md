# DBMind

**DBMind**("DB Navigator")는 오픈소스 AI 네이티브 데이터베이스 관리 도구입니다. 여러 종류의 DB 엔진을 동시에 연결하여, 하나의 자연어 질의로 엔진 경계를 가로질러(cross-engine) 데이터를 탐색하는 것을 목표로 합니다. 사용성 모델은 DBeaver류의 범용 DB 관리 GUI에 AI 기능을 결합한 형태를 지향합니다.

> 상태: 초기 개발 단계(early-stage). 아직 GUI, MCP 서버, 자연어 질의 처리는 구현되지 않았습니다.

## 지금까지 구현된 것 (Core Connector Layer)

MVP의 첫 단계로, 이종 엔진(Oracle + PostgreSQL)에 대한 공통 커넥터 추상화 코어가 구현되어 있습니다 (`SPEC-DB-001`).

- **`packages/core`** (`@dbmind/core`) — 모든 엔진 adapter가 구현하는 공통 `Connector` 인터페이스(`connect`/`disconnect`/`introspectSchema`/`executeReadQuery`), 엔진 중립 스키마 중간 표현(IR), 구조화된 에러 타입, read-only 경계 가드, `CredentialStore` 추상화(환경변수 기본 구현).
- **`packages/connector-postgresql`** (`@dbmind/connector-postgresql`) — PostgreSQL adapter (`pg` 기반).
- **`packages/connector-oracle`** (`@dbmind/connector-oracle`) — Oracle adapter (`oracledb`, Thin mode — Instant Client 설치 불필요).

이 코어 레이어는 향후 GUI와 MCP 서버가 공유할 단일 기반이 됩니다. 쓰기 작업(DDL/DML), 자연어→SQL 변환, 이종 엔진 교차 질의(cross-engine join)는 이 단계의 범위가 아니며, 추후 별도 SPEC에서 다룹니다.

## 개발

```bash
npm install
npm run lint
npx vitest run --coverage
```

모노레포는 npm workspaces(`packages/*`)로 구성되어 있고, TypeScript strict 모드와 vitest를 사용합니다.

## 라이선스

(미정)
