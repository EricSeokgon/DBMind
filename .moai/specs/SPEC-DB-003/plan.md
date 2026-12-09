# SPEC-DB-003 구현 계획 (plan.md)

> 연관 문서: `spec.md` (요구사항), `acceptance.md` (인수 기준)

## 1. 배경 및 목표

`SPEC-DB-001`(Connector + 공통 IR)과 `SPEC-API-002`(MCP 서버 노출)가 각각 "cross-engine 분해/조인"과 "서버 사이드 오케스트레이션"을 명시적으로 범위 밖으로 남겼다. 본 SPEC은 그 공백 — 이미 분해된 두 엔진별 하위 질의의 결과를 애플리케이션 레벨에서 병합하는 코어 라이브러리 기능 — 을 메운다. 완료 시점에 `packages/core`는 `Connector` 두 인스턴스 + 두 개의 네이티브 SQL + join 사양을 받아 병합된 결과(또는 구조화된 에러)를 반환하는 `executeCrossEngineQuery` 함수를 제공해야 한다.

## 2. 핵심 설계 결정 (변경 가능성 높은 순서로 정렬)

변경 가능성이 높은(되돌리기 어려운) 결정을 먼저 다루고, 기계적인 작업은 뒤쪽(§7)에 배치한다.

### 2.1 core-vs-MCP 노출 범위 결정 — 변경 영향도: 높음 (가장 먼저 합의해야 하는 결정)

**결정: 이 SPEC은 `packages/core`에만 새 기능을 추가하고, `packages/mcp-server`는 수정하지 않는다.**

근거:
- 기존 레이어링 관례가 이미 확립되어 있다 — `SPEC-DB-001` = core 능력(capability), `SPEC-API-002` = 그 능력의 MCP 노출(exposure). 이종 교차 질의 "능력" 자체를 먼저 core에 확립하고, 그것을 외부(MCP)로 노출할지/어떤 모양의 도구로 노출할지는 **별개의 결정**으로 미룬다.
- `SPEC-API-002/spec.md` §6은 "서버 사이드 cross-engine 질의 오케스트레이션/집계"가 "추후 `SPEC-DB-003`으로 **승격될 수 있다**"고만 적어두었다 — MCP 노출을 이 SPEC에서 반드시 해야 한다고 확정한 바는 없다. "오케스트레이션 로직이 존재하는가"와 "그 로직이 MCP 도구로 노출되는가"는 독립적인 두 질문이다.
- MCP 도구로 노출하려면 추가로 결정해야 할 사항이 많다 — connectionId 2개를 받는 입력 스키마 설계, 응답 payload 크기/페이지네이션 정책, AI 클라이언트가 이미 "두 번 호출해 직접 조합"하는 현재 MVP 흐름과의 공존/대체 여부. 이 결정들은 core API가 실제로 안정화된 뒤에 내리는 것이 더 저렴하다 — core 함수 시그니처가 바뀌면 MCP 도구 스키마도 다시 바뀌어야 하므로, 두 레이어를 한 SPEC에서 동시에 흔드는 것은 변경 비용을 키운다.
- core-only로 범위를 좁히면 이 SPEC은 Tier M(3-파일) 규모로 유지된다. MCP 노출까지 포함하면 `packages/mcp-server`의 `registry`/`schemas`/`tools` 전부에 영향이 미쳐 Tier L로 격상되었을 것이다.

결론: MCP 도구(예: `execute_cross_engine_query`)로의 노출은 **별도의 후속 SPEC**(가칭 `SPEC-API-004` 또는 그 이상 번호)에서, 본 SPEC의 core API가 실제 사용 패턴(특히 join-key coercion이 실제로 얼마나 필요한지)을 보여준 뒤에 다루는 것을 권장한다.

### 2.2 `CrossEngineSubquery` / `JoinSpec` / `CrossEngineQueryResult` 타입 설계 — 변경 영향도: 높음

- `CrossEngineSubquery`는 이미 연결된 `Connector` 인스턴스를 직접 받는다(connectionId 문자열이 아님) — core 레이어는 connectionId/registry 개념을 모른다(그 개념은 `SPEC-API-002`의 `packages/mcp-server/src/registry`에 속한다). 향후 MCP 노출 SPEC이 connectionId → Connector 해석을 담당하게 된다.
- join key는 두 가지를 함께 지정해야 한다: (a) 하위 질의 **결과**에서 join 값을 읽을 컬럼명(`joinKeyColumn`), (b) 그 값의 **원천** 테이블/컬럼(`joinKeySource`) — IR에서 `neutralType`을 조회하기 위함. 결과 컬럼명만으로는 타입을 알 수 없다(`QueryResult.rows`는 `unknown[][]`로 타입 정보가 없음, `Connector.ts` 확인됨).
- 영향 범위: 이후 모든 merge 로직, 타입 호환성 검증 로직, 그리고 향후 MCP 노출 SPEC이 전부 이 타입 모양에 의존한다.

### 2.3 Join-key 타입 호환성 검증 — 변경 영향도: 높음 (SPEC-DB-001 위험 직결 대응)

`SPEC-DB-001/plan.md` §5 위험 분석에 명시된 위험 — "공통 IR 모델이 두 엔진의 타입 차이를 과도하게 단순화 → 향후 cross-engine 질의에서 타입 불일치 버그" — 을 본 SPEC에서 직접 해소해야 한다.

- 결정: `NeutralColumnType`(6종)을 4개의 호환성 family로 묶는다 — numeric(`integer`/`float`), textual(`string`), temporal(`date`/`timestamp`), boolean(`boolean`). `binary`/`json`/`unknown`은 "opaque" — 같은 타입이라도 coercion 없이는 비교하지 않는다(`spec.md` §5 family table).
- family가 다르면 **실행 전에** 거부한다(두 하위 질의를 실행한 뒤 병합 단계에서 실패하는 것보다, 쿼리를 아예 실행하지 않는 쪽이 비용이 낮고 의도도 분명하다).
- family가 같아도 드라이버별 값 표현이 다를 수 있다(Oracle Thin mode NUMBER가 문자열로 반환되는 사례가 알려져 있음, `SPEC-DB-001/plan.md` §5). 따라서 "IR 타입 레이블 비교"만으로 끝내지 않고, 실제 병합 비교 직전에 family별 **값 정규화**(숫자→`Number()`, 문자열→trim, 시간→ISO 문자열)를 추가로 거친다. IR 타입 비교는 "family가 근본적으로 다른 경우"를 막고, 값 정규화는 "family는 같은데 표현만 다른 경우"의 거짓 음성(false negative, 실제로는 같은 값인데 다르다고 판단)을 막는다 — 두 메커니즘이 서로 다른 실패 모드를 담당한다.

## 3. 마일스톤 (Priority 기반, 시간 추정 없음)

변경 가능성이 높은 결정(타입/인터페이스)을 앞에, 기계적 작업을 뒤에 배치한다.

- **M1** (Priority High): `CrossEngineSubquery` / `JoinSpec` / `CrossEngineQueryResult` / `CrossEngineError` 타입 정의 (`packages/core/src/cross-engine/types.ts`) — §2.2 결정의 구현
- **M2** (Priority High): Neutral-type family table + `checkJoinKeyCompatibility(connectorA, sourceA, connectorB, sourceB)` 함수 — 각 커넥터의 `introspectSchema()`를 호출해 join key 컬럼의 `neutralType`을 조회하고 family를 비교 (§2.3)
- **M3** (Priority High): `executeCrossEngineQuery` 본체 — 타입 호환성 검증(M2) → 두 하위 질의 동시 실행(`Promise.allSettled` 기반) → partial failure 분기(REQ-007, REQ-008) → 병합 호출
- **M4** (Priority High): 병합/정규화 로직 — family별 값 정규화 함수(REQ-006), inner/left join 병합 알고리즘, 컬럼 네임스페이싱(좌/우 접두사)
- **M5** (Priority Medium): 명시적 coercion directive 지원 — 호환성 검증 우회 + coercion-normalized 비교 (REQ-012)
- **M6** (Priority Medium): per-engine 진단 정보(row count) 포함 — REQ-011(보조 기능, 비차단)
- **M7** (Priority Medium, 기계적 작업 — 마지막 배치): 단위/통합 테스트 작성(정상 병합, partial failure, 타입 불일치 거부, coercion 우회, 빈 결과 엣지 케이스), 커버리지 확인, `@MX:ANCHOR`/`@MX:SPEC` 태깅

## 4. 기술 스택 세부사항

- 런타임: Node.js LTS, TypeScript (`SPEC-DB-001`과 동일 — 재확정 불필요)
- 재사용: `packages/core/src/connector/Connector.ts`의 `Connector`/`ConnectorError`/`isConnectorError`, `packages/core/src/schema/ir.ts`의 `SchemaIR`/`ColumnIR`/`NeutralColumnType`을 그대로 import — 재정의 금지
- 신규 모듈 위치: `packages/core/src/cross-engine/` (새 하위 디렉터리) — `types.ts`, `compatibility.ts`, `executeCrossEngineQuery.ts` 로 분리 권장(단일 파일로 합쳐도 무방하나, 타입/호환성 검증/실행 로직의 책임이 명확히 다르므로 분리가 가독성에 유리)
- 로컬 테스트 환경: `SPEC-DB-001`이 이미 구축한 PostgreSQL(Docker)/Oracle(XE Docker) 통합 테스트 환경 재사용

## 5. 위험 분석 및 완화책 (Risk Analysis & Mitigation)

| 위험 | 영향 | 완화책 |
|---|---|---|
| **(SPEC-DB-001 §5 직계 위험) 공통 IR 모델이 두 엔진의 타입 차이를 과도하게 단순화 → cross-engine 질의에서 타입 불일치 버그** | join key가 실제로는 호환되지 않는 두 컬럼을 매칭시켜 잘못된 결과를 반환, 또는 실제로는 호환되는 두 컬럼을 거부 | §2.3의 2단계 방어: (1) family 기반 IR 타입 비교로 근본적으로 다른 타입을 실행 전에 거부, (2) family가 같아도 실제 병합 비교 시 family별 값 정규화를 거쳐 드라이버별 표현 차이(Oracle NUMBER 문자열 반환 등)를 흡수. 두 메커니즘을 Oracle+PostgreSQL 조합으로 명시적으로 테스트(M7) |
| 한쪽 하위 질의만 실패했을 때 성공한 쪽 결과만 조용히 반환하여 사용자가 교차 질의가 "부분적으로만" 수행됐음을 인지하지 못함 | 데이터 누락을 데이터 부재로 오인 — 신뢰 저하 | REQ-007/REQ-008로 명시적 금지. `Promise.allSettled`로 두 결과를 모두 수집한 뒤, 하나라도 `isConnectorError`면 병합을 수행하지 않고 어느 쪽이 실패했는지 명시한 구조화된 에러를 반환(M3) |
| join key로 지정된 컬럼이 실제로 두 테이블에 존재하지 않거나, `introspectSchema()` 결과에서 찾을 수 없음 | `checkJoinKeyCompatibility`가 조회 실패 시 처리되지 않은 예외를 던질 위험 | 컬럼 조회 실패 자체를 구조화된 에러 사유(`incompatible_join_key_types`의 하위 케이스 또는 별도 사유)로 반환하도록 M2에서 설계 — 처리되지 않은 예외(unhandled exception)를 던지지 않는다(SPEC-DB-001 REQ-007과 동일한 원칙 적용) |
| 병합 알고리즘이 큰 쪽 테이블에 대해 O(n*m) 전체 스캔으로 구현되어 성능 저하 | 결과 행 수가 커질수록 병합 지연 심화 | MVP는 작은 쪽(또는 우측) 결과를 해시맵으로 구성한 뒤 다른 쪽을 순회하는 O(n+m) 방식으로 구현(M4). 대규모 결과 집합에 대한 추가 최적화(스트리밍, 페이지네이션)는 범위 밖이며 `@MX:DEBT`로 표시해 향후 과제로 남긴다 |
| core-only 범위 결정(§2.1)이 "MCP로 당장 노출하지 않음"을 의미하는데, 사용자가 이미 MCP 경로로 cross-engine 질의를 기대할 수 있음 | 기대와 실제 범위의 불일치로 인한 재작업 요청 | `spec.md` §6 "Out of Scope — MCP 도구 노출"에 결정과 근거를 명시하고, 이 plan.md §2.1에서 사유를 상세히 기록하여 추적 가능하게 함. 후속 SPEC 후보로 명시적으로 남김 |

## 6. Core-vs-MCP 결정 요약 (작업 지시 §요구 — 명시적 재확인)

**결정: core-only.** `packages/core/src/cross-engine/`에만 신규 코드를 추가하며, `packages/mcp-server`는 이 SPEC에서 수정하지 않는다. 사유는 §2.1에 상세 기술. 요약하면 — (1) 기존 레이어링 관례(DB-001=core, API-002=MCP 노출) 유지, (2) MCP 노출에 필요한 추가 설계 결정(스키마, 응답 크기, 기존 2-call MVP와의 공존)을 core API 안정화 이전에 섞지 않기 위함, (3) 범위를 Tier M으로 유지해 과도한 형식화를 피하기 위함(`spec-workflow.md` § SPEC Complexity Tier의 LEAN 원칙).

## 7. 작업 분해 구조 (Task Decomposition) — 기계적 배치 목록

- `packages/core/src/cross-engine/types.ts` — `CrossEngineSubquery`, `JoinSpec`, `CrossEngineQueryResult`, `CrossEngineError`, `CrossEngineOutcome` (§2.2)
- `packages/core/src/cross-engine/compatibility.ts` — family table, `checkJoinKeyCompatibility` (§2.3)
- `packages/core/src/cross-engine/normalize.ts` — family별 값 정규화 함수
- `packages/core/src/cross-engine/executeCrossEngineQuery.ts` — 본체 orchestration 함수
- `packages/core/src/cross-engine/index.ts` — 공개 export 정리

## 8. 참고 / 연관 SPEC

- `SPEC-DB-001` (선행, 완료) — `Connector`/`SchemaIR`/`ConnectorError` 재사용 대상. §5 위험 항목을 본 SPEC에서 직접 해소.
- `SPEC-API-002` (계보상 선행, 완료) — "서버 사이드 오케스트레이션"을 이 SPEC으로 이양한 출처. 기술적 인터페이스 의존은 아님(§6/§2.1).
- (미생성) 후속 MCP 노출 SPEC — 본 SPEC의 core API가 안정화된 뒤, `execute_cross_engine_query` 류 MCP 도구 노출 여부/모양을 다룰 후보.
