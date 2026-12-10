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

- **SPEC-DB-003**: 이종 엔진 교차 질의(cross-engine) 분해 결과 병합 및 조인 — Oracle + PostgreSQL. `product.md` §3.1("이종 멀티 엔진 자연어 통합 질의")의 기초 레이어를 **코어 라이브러리 수준에서** 완성한다. 이미 분해된 두 개의 엔진별 네이티브 SQL 하위 질의와 join 사양을 입력으로 받아, 각 커넥터를 통해 동시 실행하고 애플리케이션 레벨에서 병합한다.
  - `@dbmind/core` (`packages/core/src/cross-engine`): `executeCrossEngineQuery(subqueries, join)` 공개 함수 — inner/left 병합, partial failure 명시적 보고(한쪽 실패 시 성공한 쪽 결과만 조용히 반환하지 않음), join-key neutral-type family 호환성 사전 검증(`checkJoinKeyCompatibility`, family 불일치/opaque 타입은 명시적 coercion 없이 실행 전 거부), family별 값 정규화(드라이버 표현 차이 흡수), 선택적 coercion directive를 통한 우회, 선택적 per-engine 진단(row count).
  - 자연어→하위 질의 분해, SQL 레벨 교차 엔진 조인, N>2 엔진 동시 조인, 쓰기 작업은 범위 밖으로 유지(`SPEC-DB-001`/`SPEC-API-002`의 기존 결정과 동일).
  - **이 기능은 아직 MCP 도구로 외부에 노출되지 않았다** — `packages/mcp-server`에 대한 수정은 없으며(core-only 범위), AI 클라이언트가 이 기능을 직접 호출할 수 있는 경로는 현재 존재하지 않는다. MCP 노출은 명시적으로 후속 과제로 남겨둔다(`spec.md` §6).
  - 인수 기준 AC-001 ~ AC-011 전체 PASS(AC-008 진단 기능은 보조 기능, 미충족 시 블로커 아님 — 이번 구현에서는 충족됨).
  - 테스트 커버리지 95.67%(threshold 85% 초과), 모노레포 전체 189개 테스트 전부 PASS, TypeScript strict 빌드/ESLint 경고·에러 0건.

- **SPEC-API-004**: MCP 서버 — 이종 엔진 통합 질의 도구 노출. `SPEC-DB-003`이 `packages/core`에 완성한 `executeCrossEngineQuery`를 새 MCP 도구 `execute_cross_engine_query`로 노출하여, AI 클라이언트가 한 번의 도구 호출로 이종 엔진 교차 질의 병합 결과를 받을 수 있게 함 — `SPEC-DB-003/spec.md` §6이 명시적으로 후속 과제로 이양한 공백을 닫는다. 이로써 `product.md` §3.1("이종 멀티 엔진 자연어 통합 질의")의 핵심 차별점이 MCP를 통해 end-to-end로 사용 가능해졌다(이전까지는 `packages/core` 라이브러리 수준에서만 사용 가능했음).
  - `@dbmind/mcp-server` (`packages/mcp-server/src/tools/execute-cross-engine-query.ts`): `buildExecuteCrossEngineQueryResult(registry, subqueries, join)` — 정확히 2개의 `connectionId` 기반 하위 질의를 `ConnectionRegistry.resolveConnector()`로 병렬 해석한 뒤 `@dbmind/core`의 `executeCrossEngineQuery`에 변형 없이 위임하는 순수 입력/출력 변환 레이어(위임 전용 래퍼). 연결 해석 실패(`source: "connection_resolution"`)와 core 실행 에러(`source: "core"`) 두 출처를 태그로 구분해 반환하며, 성공/실패 모든 경로에서 해석에 성공한 커넥터를 `finally` 블록으로 반드시 `disconnect()`.
  - `packages/mcp-server/src/schemas/connections.ts`: `subqueries`를 Zod 2-튜플로 강제(2개 초과/미달 거부), `connectionId`를 문자열로 강제(`Connector` 인스턴스 직접 전달 거부) — REQ-009/REQ-012의 스키마 레벨 구현.
  - `packages/mcp-server/src/server.ts`: `registerExecuteCrossEngineQueryTool(server, registry)` 등록 추가 — 기존 3개 도구(`list_connections`/`introspect_schema`/`execute_read_query`)와 동일 평면의 4번째 MCP 도구.
  - `SPEC-DB-003`의 join-key 호환성 검증·값 정규화·병합 알고리즘·partial-failure 판정 로직은 재구현하지 않고 그대로 위임(REQ-008); 쓰기 가능 도구는 노출하지 않으며 기존 read-only 경계(`SPEC-DB-001` REQ-009, `SPEC-DB-003` REQ-015)는 변경 없이 유지(REQ-010).
  - 인수 기준 AC-001 ~ AC-009b, AC-010(코드 리뷰) ~ AC-012 총 13건 전체 PASS.
  - 테스트 13개 신규 추가(모노레포 전체 189 → 202개 전부 PASS), 빌드/린트 클린, TypeScript strict 타입 에러 0건.
  - Residual-risk: 실 PostgreSQL/Oracle 엔진에 연결된 상태의 MCP 호스트(Claude Desktop 등) 통합 세션은 미실행 — 모킹 기반 유닛 테스트로만 검증됨(기존 3개 도구와 동일한 검증 수준).
