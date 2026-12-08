# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

### Added

- **SPEC-DB-001**: 이종(heterogeneous) 엔진 커넥터 및 공통 스키마 추상화 코어 — Oracle + PostgreSQL MVP.
  - `@dbmind/core` (`packages/core`): 공통 `Connector` 인터페이스(`connect`/`disconnect`/`introspectSchema`/`executeReadQuery`), 엔진 중립 스키마 IR(`SchemaIR`/`TableIR`/`ColumnIR`/`PrimaryKeyIR`/`ForeignKeyIR`/`IndexIR`), 구조화된 `ConnectorError`, read-only 경계 가드(`readOnlyGuard.ts`), `CredentialStore` 추상화 + 환경변수 기본 구현(`EnvCredentialStore`).
  - `@dbmind/connector-postgresql` (`packages/connector-postgresql`): PostgreSQL adapter (`pg.Pool` 기반), 에러 매핑, 스키마 매핑, `pg.Pool`의 네이티브 커넥션 풀링 재사용.
  - `@dbmind/connector-oracle` (`packages/connector-oracle`): Oracle adapter (`oracledb`, Thin mode — Instant Client 불필요), 에러 매핑, 스키마 매핑.
  - 인수 기준 AC-001 ~ AC-004, AC-007, AC-008, AC-010 전체 검증(모킹 기반); AC-005, AC-006 두 엔진 모두 모킹 기반 검증; AC-009(Optional, 커넥션 풀링)은 PostgreSQL 측 완료, Oracle 측은 명시적으로 비차단(non-blocking) 보류.
  - 테스트 커버리지 95.53% (threshold 85% 초과 달성), ESLint/TypeScript strict 모드 경고·에러 0건.
  - Residual-risk: 실제 PostgreSQL/Oracle 서버 대상 통합 테스트는 이번 환경에 Docker 데몬이 없어 수행되지 않음(모킹 기반 검증으로 대체); 향후 CI 환경에서 실 서버 통합 테스트 추가 권장.

- **SPEC-API-002**: MCP 서버 — 스키마 조회 및 읽기 전용 쿼리 실행 도구 노출. `SPEC-DB-001`의 `Connector` 코어 레이어를 MCP(Model Context Protocol) 서버로 외부에 노출하여, Claude Desktop 등 AI 클라이언트가 DBMind 기능을 바로 사용할 수 있게 함 — DBMind의 첫 번째 시연 가능한 외부 표면.
  - `@dbmind/mcp-server` (`packages/mcp-server`): `@modelcontextprotocol/sdk`의 `McpServer` + `registerTool` 기반 MCP 도구 3개 — `list_connections`(등록된 연결 목록, 자격증명 미노출), `introspect_schema(connectionId)`(`SPEC-DB-001` 코어 레이어의 공통 IR 스키마 위임 반환), `execute_read_query(connectionId, sql)`(일치하는 connector로 위임 실행, DDL/DML 거부).
  - 모든 도구는 Zod 스키마로 입력/출력을 검증하며, `SPEC-DB-001`의 core 계층 로직을 재구현 없이 위임 호출.
  - 인수 기준 AC-001 ~ AC-006, AC-008 전체 PASS; AC-007(리소스 구독 알림, stretch)은 명시적으로 DEFERRED(MVP 필수 아님).
  - 테스트 23개 전부 PASS(모노레포 전체 146개), 빌드/린트 클린, 실제 stdio MCP 클라이언트(`@modelcontextprotocol/sdk`의 `Client`+`StdioClientTransport`) 통합 체크 통과.
  - Residual-risk: 실 PostgreSQL/Oracle 엔진에 연결된 상태의 happy-path는 이번 샌드박스에 실 DB 인스턴스가 없어 모킹 기반 유닛 테스트로만 검증됨; 실제 Claude Desktop/Cursor/VS Code MCP 호스트와의 통합 세션은 미실행 — 실 DB 자격증명을 가진 운영자의 추가 검증 권장.
