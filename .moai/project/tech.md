# DBMind — 기술 스택 (사전 설계안 / Target Tech Stack)

> ⚠️ 신규(empty) 프로젝트 — 아직 `package.json`, git 저장소가 없다. 아래는 `interview.md`의 결정 사항과 일반적인 생태계 현황(2025년 기준)을 토대로 한 목표 기술 스택이다.

## 1. 핵심 런타임/언어: TypeScript / Node.js

**결정됨** (interview.md Round 4)

선택 근거:
- 참고 프로젝트 **kordoc**과 동일한 스택 — 동일한 "AI가 문서/데이터를 읽고 쓰도록 매개"하는 아키텍처 패턴을 참고하는 데 유리하다.
- Anthropic의 **MCP(Model Context Protocol) SDK**(`@modelcontextprotocol/sdk`)가 TypeScript에서 가장 성숙한 1급(first-class) 지원을 받는다 — `McpServer` 클래스와 `registerTool(name, config, handler)` API로 도구를 등록하며, 입력/출력 스키마를 Zod로 정의한다. ([공식 TS SDK 문서](https://ts.sdk.modelcontextprotocol.io/v2/servers/tools.html), [GitHub typescript-sdk](https://github.com/modelcontextprotocol/typescript-sdk/blob/main/docs/servers/tools.md))
- PostgreSQL 드라이버 생태계(`node-postgres`/`pg`)가 Node.js에서 가장 널리 쓰이고 안정적이다.

## 2. MVP 엔진별 드라이버

**결정됨 (엔진 선택)** / **확인 필요 (세부 버전/라이브러리 옵션)** — (interview.md Round 7)

| 엔진 | 드라이버(예상) | 비고 |
|---|---|---|
| **Oracle** | `node-oracledb` (Oracle 공식 Node.js 드라이버) | Oracle Instant Client 의존성이 있을 수 있어 개발 환경 요구사항에 영향 — §5 참조 |
| **PostgreSQL** | `node-postgres` (`pg`) 또는 `postgres.js` | interview.md Round 4에서 `pg` 생태계를 명시적으로 근거로 언급. 최종 라이브러리 선택(pg vs postgres.js vs Drizzle/Prisma 등 ORM 경유)은 SPEC 단계에서 확정 |

확장 대상(MVP 범위 아님, 로드맵): MySQL(`mysql2`), SQLite(`better-sqlite3`), MongoDB(`mongodb` 공식 드라이버) — **결정됨 (로드맵 존재)**, 구체 시점/우선순위는 미정.

## 3. 이종 엔진 통합 질의 추상화 계층 (개념)

**결정됨 (필요성)** — 구체 구현 방식은 **확인 필요** (SPEC 단계)

핵심 가치인 "이종 멀티 엔진 자연어 통합 질의"를 지원하기 위해, 엔진별 드라이버 위에 공통 추상화 계층이 필요하다. 이 계층의 책임(개념적 설계, 구현 세부는 미정):

1. **커넥터 공통 인터페이스**: 모든 엔진 커넥터(Oracle, PostgreSQL, 추후 MongoDB 등)가 구현하는 공통 계약 — 연결(connect), 스키마 조회(introspect schema), 질의 실행(execute query) 등.
2. **공통 스키마 모델**: 관계형(테이블/컬럼/외래키)과 문서형(컬렉션/필드) 스키마를 모두 표현할 수 있는 엔진-중립적 중간 표현(intermediate representation). 자연어 질의가 이 중간 표현을 참조하여 "어떤 엔진의 어떤 테이블/컬렉션에 질의해야 하는지" 판단하는 데 쓰인다.
3. **이종 질의 오케스트레이션**: 하나의 자연어 질의를 여러 엔진에 걸친 하위 질의로 분해하고, 각 엔진에서 실행한 결과를 다시 집계/조인(JOIN에 준하는 연산)하여 사용자에게 반환한다. 관계형 DB 간(Oracle↔PostgreSQL) 조인은 SQL 레벨 조인이 불가능하므로 애플리케이션 레벨에서 결과를 병합하는 방식이 필요할 것으로 예상된다 — 구체 알고리즘은 **확인 필요**.

## 4. 자연어 → 쿼리 번역 지점 (MCP SDK 연계)

**결정됨** (interview.md Round 8)

- **MCP 모드**: DBMind MCP 서버는 "스키마 설명 도구(schema introspection tool)"와 "쿼리 실행 도구(query execution tool)"를 `registerTool`로 노출한다. 자연어 → 실제 쿼리 변환은 **MCP 클라이언트 쪽 AI(예: Claude Desktop에 내재된 Claude)**가 노출된 스키마 정보를 참고하여 직접 수행한다 — DBMind 자체는 NL→Query 변환 로직을 내장하지 않는 구조.
- **GUI 모드**: DBMind 자체가 LLM을 호출한다. 두 가지 방식을 모두 지원한다 — (1) 사용자가 자신의 AI API 키(Anthropic/OpenAI 등)를 입력해 클라우드 LLM을 쓰는 방식, (2) 로컬/오프라인에서 돌아가는 오픈소스 LLM을 선택하는 방식. 구체적인 지원 모델 목록·API 키 보관 방식·로컬 모델 런타임(예: Ollama 연동 여부)은 SPEC 단계에서 확정.
- **쓰기(write) 안전장치**: 자연어 질의 결과로 DDL/DML이 생성되는 경우, MCP 모드와 GUI 모드 모두 **실행 전 사람 승인이 필수**다 (product.md §3.4). 승인 UI/UX 흐름의 구체적 설계는 SPEC 단계에서 확정.

## 5. 개발 환경 요구사항 (예상)

**확인 필요** (SPEC 단계에서 확정) — 아래는 선택된 기술 스택에서 일반적으로 요구되는 사항의 예시:

- **Node.js**: LTS 버전 (예: Node.js 20.x 이상) — 정확한 최소 버전은 SPEC에서 확정
- **패키지 매니저**: npm, pnpm, 또는 yarn 중 선택 — 미정
- **Oracle 클라이언트**: `node-oracledb`의 Thick 모드 사용 시 Oracle Instant Client 설치가 필요할 수 있음(Thin 모드는 불필요) — 선택 미정
- **PostgreSQL**: 로컬 개발/테스트용 PostgreSQL 인스턴스(또는 Docker 컨테이너)
- **MCP 클라이언트 테스트 환경**: Claude Desktop, Cursor, 또는 VS Code 확장 등 MCP 호환 클라이언트로 수동 통합 테스트
- **GUI 프레임워크**: 데스크톱(예: Electron) 또는 웹(예: React/Next.js) 중 택일에 따라 추가 빌드 도구 필요 — structure.md §4 참조, 미정

## 6. 라이선스

**결정됨** (interview.md Round 8) — **MIT 라이선스**. 참고 프로젝트 kordoc과 동일.
