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

- **SPEC-DB-005**: 쓰기 승인 게이트 — DDL/DML 제안·승인·실행 2단계 API (Oracle + PostgreSQL). **DBMind가 처음으로 데이터베이스에 "쓸" 수 있게 되었다** — 지금까지의 모든 SPEC(`SPEC-DB-001`, `SPEC-API-002`, `SPEC-DB-003`, `SPEC-API-004`)은 의도적으로 읽기 전용이었으며, 본 SPEC이 그 공백을 메운다. `product.md` §3.4·`interview.md` Round 8에서 확정된 유일한 안전장치 — **승인-후-실행(approval-before-execution)** — 을 `packages/core` 라이브러리 레이어에 기계적으로 강제한다.
  - `@dbmind/core` (`packages/core/src/safety`): `proposeWrite(sql)` — 후보 SQL을 단일 DDL/DML 쓰기 문으로 분류하고, 문장 자체·고유 식별자·내용에 암호학적으로 묶인 승인 토큰(HMAC-SHA256)·유효 기간(TTL)을 포획한 불변 "쓰기 제안"을 반환한다(`writeProposalGate.ts`). 분류기는 기존 `readOnlyGuard.ts`(`SPEC-DB-001` REQ-009)를 재사용·수정하지 않고 완전히 독립적으로 재구현했다(`writeStatementGuard.ts`).
  - `Connector` 인터페이스에 `executeApprovedWrite(proposal, approvalToken)` 메서드 추가 — Oracle adapter와 PostgreSQL adapter 양쪽 모두 구현. 토큰이 제안 생성 당시의 내용(SQL·식별자·만료 시각)과 정확히 일치할 때만, 제안에 포획된 SQL을 실행한다. 토큰 검증 실패·만료·재사용 시도는 모두 구조화된 에러(`approval_token_mismatch`/`proposal_expired`/`proposal_already_consumed`)로 보고된다.
  - **TOCTOU 방지**: 승인 토큰은 제안의 "식별자"가 아니라 "내용"(`id|sql|expiresAt`)에 묶인 HMAC이므로, 제안 생성 후 내용이 변조되면 토큰 검증이 자동으로 실패한다. 토큰 비교는 `node:crypto`의 `timingSafeEqual`(상수 시간 비교)을 사용해 타이밍 사이드채널을 차단한다. 난수는 모두 `node:crypto`의 CSPRNG `randomBytes` 기반(`Math.random()` 사용 없음).
  - **단일 사용(single-use) + 유효 기간(TTL) 강제**: 이미 실행된 제안의 재사용은 거부되며, 만료된 제안은 토큰이 정확해도 실행이 거부된다.
  - **범위: core-only — 아직 GUI나 MCP 도구로 노출되지 않음.** 이 쓰기 안전장치는 현재 `packages/core`와 두 엔진 adapter에만 존재하며, `packages/mcp-server`는 수정하지 않았다(변경 없음을 `git diff --stat`으로 확인). 사람이 실제로 제안된 SQL을 보고 승인/거부를 입력하는 UX(CLI 프롬프트, GUI 다이얼로그, MCP 클라이언트 확인)는 이 SPEC의 범위가 아니며, 별도의 후속 SPEC(MCP 노출, GUI 승인 다이얼로그)이 필요하다.
  - **안전장치는 승인-후-실행 하나뿐 — 자동 롤백/undo 없음.** `interview.md` Round 8이 명시한 대로, 실행 후 되돌리는 메커니즘(트랜잭션 롤백, 백업 기반 undo)은 의도적으로 구현하지 않았다.
  - **동시성 범위 한정(disclosed MVP limitation)**: 단일 사용·TTL 추적은 `Connector` 인스턴스별 프로세스-로컬 메모리(`Set<string>`)에 의존한다 — GUI와 MCP 서버가 동시에 실행되며 같은 제안을 공유하는 다중 프로세스 시나리오의 분산 집행 보장은 범위 밖이며, 코드에 `@MX:DEBT`/`@MX:CEILING`/`@MX:UPGRADE`로 명시적으로 기록되어 있다.
  - 인수 기준 AC-001 ~ AC-015 전체(15/15) PASS. 테스트 51개 신규 추가(모노레포 전체 202 → 253개 전부 PASS), 빌드/타입체크 클린(4개 패키지), 린트 클린(0 에러/0 경고), `packages/core/src/safety/` 커버리지 98.07%.
  - Residual-risk: AC-010(Oracle commit durability)의 실 DB 재조회 통합 시나리오는 이번 환경에 로컬 Oracle XE가 없어 유닛 레벨 mock assertion으로 대체 검증됨; HMAC `secretKey`는 프로세스 재시작마다 재생성되어 재시작 전 미실행 제안은 영구히 무효화됨(의도된 동작, 별도 시나리오 테스트는 미실행).
