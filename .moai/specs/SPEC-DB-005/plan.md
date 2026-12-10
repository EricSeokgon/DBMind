# SPEC-DB-005 구현 계획 (plan.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-020), `acceptance.md` (인수 기준), `design.md` (아키텍처 설계), `research.md` (코드베이스 리서치)
> v0.1.1: REQ-003/REQ-012/REQ-013 분리(D3)에 따른 신규 REQ 번호로 아래 인용을 갱신했다.
> v0.1.2: Tier M → Tier L 격상에 따라 본 문서 §2(핵심 설계 결정)·§5(위험 분석)의 내용 중 아키텍처/설계결정에 해당하는 부분이 `design.md`로 승격되었다(내용 복제가 아니라 Tier L 형식으로의 재구성). 이 plan.md의 REQ 인용·마일스톤·작업 분해 내용 자체는 변경하지 않았다.
> v0.1.3: spec.md REQ-007/REQ-010 분리(D1/D2) 및 구REQ-018→신REQ-020 이동에 따라 아래 REQ 인용을 갱신했다.
> v0.1.4: plan-auditor 심사(review-1) 대응 — spec.md REQ-020을 `WHEN`으로 재작성/§4.2 이동(D1, 내용·REQ 번호 불변이므로 아래 REQ-020 인용은 그대로 유효). §2.1·§6의 "Tier M 규모 유지" 서술이 HISTORY v0.1.2의 Tier L 격상과 상충하던 것을 정정했다(D2, non-blocking) — core-only 범위 결정 자체는 바뀌지 않았다.

## 1. 배경 및 목표

`SPEC-DB-001`은 읽기 전용 `Connector` 인터페이스를 확립하면서 §6에 "쓰기 작업 및 승인/롤백 플로우"를 명시적으로 범위 밖으로 남기고 "향후 별도의 '쓰기 안전장치 SPEC'"으로 이양했다. `product.md` §3.4와 `interview.md` Round 8은 그 안전장치의 **정책**을 이미 확정했다 — 모든 쓰기는 실행 전 사람 승인이 필수이며, 자동 롤백은 선택되지 않았다. 본 SPEC은 그 정책을 `packages/core`에서 기계적으로 강제하는 **2단계(propose → confirm) API**를 구현한다. 완료 시점에 `packages/core`는 `proposeWrite(sql)`과, 모든 `Connector` adapter가 구현하는 `executeApprovedWrite(proposal, approvalToken)`을 제공해야 하며, 이 둘을 모두 거치지 않고 DDL/DML이 실행되는 경로는 존재하지 않아야 한다.

## 2. 핵심 설계 결정 (변경 가능성 높은 순서로 정렬)

변경 가능성이 높은(되돌리기 어려운) 결정을 먼저 다루고, 기계적인 작업은 뒤쪽(§7)에 배치한다.

### 2.1 core-vs-MCP 노출 범위 결정 — 변경 영향도: 높음 (가장 먼저 합의해야 하는 결정)

**결정: 이 SPEC은 `packages/core`(+ 그 엔진 adapter인 `packages/connector-postgresql`, `packages/connector-oracle`)에만 새 기능을 추가하고, `packages/mcp-server`는 수정하지 않는다.**

근거:
- 기존 레이어링 관례가 이미 두 차례 확립되어 있다 — `SPEC-DB-001`(core) → `SPEC-API-002`(MCP 노출), `SPEC-DB-003`(core) → `SPEC-API-004`(MCP 노출). 쓰기 "능력(capability)"도 동일한 순서를 따라야 한다: 먼저 core에 안전 불변식을 확립하고, 그것을 MCP 도구로 어떻게 노출할지는 **별개의, 더 무거운 결정**으로 미룬다.
- 쓰기 능력의 MCP 노출은 읽기/교차질의 노출보다 결정해야 할 사항이 훨씬 많다 — "제안(propose)"과 "승인 실행(confirm)"을 별도의 두 MCP 도구로 노출할지, AI 클라이언트가 둘 사이에서 사람에게 확인받는 흐름을 어떻게 구성할지, 승인 토큰을 MCP 응답에 어떤 형태로 실어 보낼지, 한 MCP 세션 내에서 제안의 생존 기간을 얼마로 둘지. 이 결정들은 독립 실행 GUI(`product.md` §3.5, 아직 SPEC화되지 않음)의 승인 UX 설계와도 맞물려 있어, core API가 실제 사용 패턴을 먼저 보여준 뒤에 내리는 것이 저렴하다.
- core-only로 범위를 좁히면 패키지 영향 범위가 `packages/core` + 두 connector adapter로 제한된다. (참고: 이 SPEC의 현재 Tier 분류는 **Tier L**이다 — `spec.md` frontmatter `tier: L`, HISTORY v0.1.2 참조. 이는 REQ 원자성 분리(D1~D3)로 REQ 총수가 Tier M 상한을 넘겨 기계적으로 격상된 결과이며, 아래에서 설명하는 core-vs-MCP 범위 결정과는 무관한 별개의 축이다 — REQ 개수 때문이지 범위 폭 때문이 아니다.) MCP 노출과 GUI 승인 다이얼로그까지 포함하면 `packages/mcp-server`와 아직 존재하지 않는 GUI 패키지 전체에 영향이 미쳐 패키지 영향 범위가 한층 더 커지고, 서로 다른 성격의 결정(코어 안전 불변식 vs. 사람-대상 UX)이 한 SPEC에 뒤섞인다.

결론: MCP 도구(예: `propose_write` / `execute_approved_write`) 노출과 GUI 승인 다이얼로그는 **각각 별도의 후속 SPEC**(가칭 `SPEC-API-006` 이상 번호, 그리고 아직 SPEC화되지 않은 GUI 트랙)의 대상이며, 이 SPEC의 core API가 안정화된 뒤에 다루는 것을 권장한다.

### 2.2 `proposeWrite`를 엔진 중립 순수 함수로, `executeApprovedWrite`를 `Connector` 메서드로 분리 — 변경 영향도: 높음

- `proposeWrite(sql)`은 어떤 엔진에도 연결되지 않은 **순수 함수**다 — SQL 텍스트가 단일 DDL/DML 문인지 분류하는 작업은 엔진 지식이 필요 없다(기존 `readOnlyGuard.ts`의 `isReadOnlyQuery`가 완전히 엔진 중립인 것과 동일한 전제). 이미 연결된 `Connector`를 받지 않으며, I/O를 수행하지 않는다.
- `executeApprovedWrite(proposal, approvalToken)`은 **`Connector` 인터페이스의 새 메서드**다 — `executeReadQuery`와 동일하게, "어느 엔진에 실행할 것인가"는 호출자가 어떤 `Connector` 인스턴스의 메서드를 호출하는지로 결정된다(기존 패턴 재사용, 새로운 connectionId/registry 개념을 core에 들여오지 않음).
- 배치 위치: `proposeWrite`와 그 분류기(classifier)는 `packages/core/src/safety/`에 `readOnlyGuard.ts`의 형제 파일로 추가한다 — 이 기능은 본질적으로 읍기 전용 경계와 같은 범주(안전 게이트)이며, 새 최상위 디렉터리를 만들 필요가 없다.
  - `packages/core/src/safety/writeStatementGuard.ts` — `isWriteStatement(sql)` / `assertWriteStatement(sql)` / `NotAWriteStatementError`. `readOnlyGuard.ts`의 구조(주석 스트리핑 → 단일 문장 검증 → 금지/허용 키워드 검사)를 그대로 따르되, 허용 기준이 반전된다: 단일 DDL/DML 키워드로 시작해야 하고, SELECT/WITH만으로 구성된 문장은 거부한다. **`readOnlyGuard.ts` 파일 자체는 이 SPEC에서 한 줄도 수정하지 않는다**(spec.md REQ-013, 재사용이 아니라 "병존"이다).
  - `packages/core/src/safety/writeProposalGate.ts` — `WriteProposal`/`ProposeWriteOutcome` 타입, `proposeWrite(sql, options?)` 함수, 토큰 바인딩 로직(§2.3).

### 2.3 승인 토큰을 "제안 내용에 묶인 키드 해시(keyed hash)"로 설계 — 변경 영향도: 높음 (TOCTOU 방지의 핵심)

작업 지시에서 제기된 질문 — "제안 생성과 승인 실행 사이에 SQL이 바뀌면 어떻게 되는가?" — 에 대한 설계 답:

- **거부된 대안**: 승인 토큰을 제안 식별자(id)에만 묶인 무작위 불투명 값으로 만드는 방식. 이 경우 `executeApprovedWrite`는 "토큰이 이 id에 대해 유효한가"만 검증할 수 있고, 호출자가 (같은 id, 같은 토큰을 유지한 채) 제안 객체의 `.sql` 필드를 변형해 전달하면 — 토큰 검증은 통과하지만 실제로 실행되는 SQL은 승인 당시의 SQL이 아니다. 이것은 REQ-002/REQ-004가 금지하려는 바로 그 TOCTOU(time-of-check-to-time-of-use) 취약점이다.
- **채택한 설계**: 승인 토큰을 `proposeWrite` 호출 시점에 `HMAC(secretKey, id + "|" + sql + "|" + expiresAt)`로 계산한다. `secretKey`는 `packages/core` 프로세스 시작 시 1회 생성되는 모듈 비공개 값(`node:crypto`의 `randomBytes`)으로, `WriteProposal` 객체 바깥에 머물며 절대 외부로 노출되지 않는다. `executeApprovedWrite`는 토큰을 그대로 신뢰하지 않고, 전달받은 `proposal` 객체의 `id`/`sql`/`expiresAt`로부터 **동일한 HMAC을 재계산**하여 전달된 토큰과 비교한다.
- 효과: 제안 생성 이후 `sql`(또는 `id`/`expiresAt`)이 단 한 글자라도 바뀌면, 재계산된 HMAC이 원래 토큰과 일치하지 않아 `approval_token_mismatch`로 거부된다(REQ-010, REQ-019). "토큰이 제안의 식별자에 묶인 것"이 아니라 "제안의 **내용**에 묶인 것"이라는 점이 핵심이며, 이것이 spec.md REQ-002의 "제안에 포획된 SQL만 실행하며, 호출자가 별도로 전달하는 SQL을 받지 않는다"를 암묵적 약속이 아니라 암호학적으로 검증 가능한 사실로 만든다.
- 동시에 이 설계는 "완전히 조작된 제안 객체"(실제 `proposeWrite`를 거치지 않고 임의로 만든 `{id, sql, approvalToken: "guess", expiresAt}` 형태의 객체)도 자연스럽게 거부한다 — HMAC을 재계산해 비교하는 쪽은 항상 코어이므로, 호출자가 알 수 없는 `secretKey` 없이는 유효한 토큰을 위조할 수 없다.

### 2.4 단일 사용(single-use) 집행 위치 — 변경 영향도: 중간

- HMAC 검증은 "이 제안+토큰 조합이 변조되지 않았는가"만 증명하며, "이미 한 번 실행되었는가"는 별도로 추적해야 한다(HMAC은 멱등적으로 항상 같은 값을 재계산하므로 재사용 자체를 막지 못한다).
- 결정: 각 `Connector` adapter 인스턴스가 **인스턴스 내부의 메모리 상태**(예: 소비된 제안 id의 `Set<string>`)로 "이미 실행된 제안"을 추적한다. `connect()`로 새 인스턴스가 생성될 때마다 초기화되며, `disconnect()` 이후에도 유지할 필요는 없다(해당 인스턴스는 더 이상 쓰이지 않음).
- 이것은 명시적인 MVP 범위 한정이다 — 여러 프로세스(예: GUI 프로세스와 MCP 서버 프로세스가 동시에 떠 있는 경우)가 같은 제안 객체를 공유해 양쪽에서 각각 한 번씩 실행을 시도하는 시나리오는 이 메커니즘으로 막히지 않는다(각 프로세스가 독립된 메모리 상태를 가지기 때문). spec.md §5 "동시성 범위"에 이 한계를 명시했고, 아래 §5 위험 분석에서 `@MX:DEBT`로 표시해 추적한다.

### 2.5 Oracle `autoCommit` 기본값 — 변경 영향도: 높음 (조용한 데이터 손실 위험)

- 기존 `OracleConnector.ts`의 `executeReadQuery`는 `connection.execute(sql)`을 인자 없이 호출한다 — 조회이므로 commit 여부가 결과에 영향을 주지 않는다. 그러나 `node-oracledb`는 **`autoCommit` 기본값이 `false`**다. `executeApprovedWrite`가 동일한 패턴으로 `connection.execute(sql)`만 호출하면, DDL/DML이 실행은 되지만 **커밋되지 않아 조용히 롤백될 위험**이 있다(연결이 닫히거나 다음 작업이 수행될 때).
- 결정: Oracle adapter의 `executeApprovedWrite`는 `connection.execute(proposal.sql, [], { autoCommit: true })`처럼 **명시적으로 `autoCommit: true`를 전달**해야 한다. `PostgresConnector`의 `pool.query`는 명시적 `BEGIN` 블록 밖에서 기본적으로 자동 커밋되므로 이 문제가 없다 — 두 엔진의 기본 커밋 동작이 다르다는 점을 `@MX:NOTE`로 Oracle adapter 코드에 남긴다.
- 이 위험은 §5 위험 분석에 직결 기록하고, `acceptance.md`의 내구성(durability) 검증 AC(AC-009)로 직접 테스트한다 — "실행 성공 응답을 받았다"는 것과 "실제로 커밋되어 다음 조회에서 보인다"는 것은 별개이며, 후자를 반드시 확인한다.

## 3. 마일스톤 (Priority 기반, 시간 추정 없음)

변경 가능성이 높은 결정(타입/인터페이스/토큰 바인딩)을 앞에, 기계적 작업을 뒤에 배치한다.

- **M1** (Priority High): `Connector.ts`에 `WriteProposal` / `WriteExecutionResult` / `ExecuteWriteOutcome` 타입 추가, `ConnectorError.ts`의 `ConnectorErrorReason`에 `not_a_write_statement` / `proposal_expired` / `proposal_already_consumed` / `approval_token_mismatch` 4개 추가 (§2.2 결정의 타입 기반)
- **M2** (Priority High): `packages/core/src/safety/writeStatementGuard.ts` — `isWriteStatement` / `assertWriteStatement` / `NotAWriteStatementError` (§2.2) — `readOnlyGuard.ts`는 수정하지 않음
- **M3** (Priority High): `packages/core/src/safety/writeProposalGate.ts` — 모듈 비공개 `secretKey` 생성, `proposeWrite(sql, options?)` — HMAC 기반 승인 토큰 계산 포함 (§2.3)
- **M4** (Priority High): `Connector` 인터페이스에 `executeApprovedWrite(proposal, approvalToken): Promise<ExecuteWriteOutcome>` 메서드 시그니처 추가
- **M5** (Priority High): `PostgresConnector.executeApprovedWrite` 구현 — HMAC 재계산/비교, 만료 검사, 소비된 id `Set` 검사(§2.4), `pool.query(proposal.sql)` 실행, `rowCount` 기반 `rowsAffected` 보고
- **M6** (Priority High): `OracleConnector.executeApprovedWrite` 구현 — 동일한 검증 체인 + 명시적 `autoCommit: true` (§2.5), `rowsAffected` 보고
- **M7** (Priority Medium): `proposeWrite`의 `options.ttlMs` 지원 — 시스템 상한으로 clamp (REQ-020)
- **M8** (Priority Medium, 기계적 작업 — 마지막 배치): 단위/통합 테스트(정상 경로 양쪽 엔진, 토큰 불일치, 만료, 재사용 거부, not-a-write-statement, not-connected, read-only 경계 무변경 회귀, 커밋 내구성, 제안 변조 거부), 커버리지 확인, `@MX:ANCHOR`/`@MX:NOTE`/`@MX:DEBT` 태깅

## 4. 기술 스택 세부사항

- 런타임: Node.js LTS, TypeScript (`SPEC-DB-001`과 동일 — 재확정 불필요)
- 재사용: `packages/core/src/connector/Connector.ts`의 `Connector`/`ConnectorError`/`createConnectorError`/`isConnectorError`를 그대로 확장 — 재정의 금지
- 신규 의존성 없음: 토큰 생성·HMAC 계산은 Node.js 내장 `node:crypto`(`randomBytes`, `createHmac` 또는 `timingSafeEqual`을 활용한 상수 시간 비교)로 충분하다. 새 npm 패키지를 추가하지 않는다.
- 신규 모듈 위치: `packages/core/src/safety/` (기존 `readOnlyGuard.ts`의 형제 파일로 `writeStatementGuard.ts`, `writeProposalGate.ts` 추가)
- 수정 대상 adapter 패키지: `packages/connector-postgresql/src/PostgresConnector.ts`, `packages/connector-oracle/src/OracleConnector.ts` (각각 `executeApprovedWrite` 구현 추가)
- 로컬 테스트 환경: `SPEC-DB-001`이 이미 구축한 PostgreSQL(Docker)/Oracle(XE Docker) 통합 테스트 환경 재사용

## 5. 위험 분석 및 완화책 (Risk Analysis & Mitigation)

| 위험 | 영향 | 완화책 |
|---|---|---|
| **승인 토큰이 제안 식별자에만 묶여 제안 내용(SQL) 변조를 감지하지 못함(TOCTOU)** | 사람이 승인한 SQL과 실제로 실행되는 SQL이 달라질 수 있음 — 승인-후-실행 정책의 신뢰 기반이 무너짐 | §2.3의 키드 해시(HMAC) 바인딩 — 토큰을 제안의 **내용**(`id`+`sql`+`expiresAt`)으로부터 재계산 가능하게 하여, 생성 이후 내용이 바뀌면 검증이 반드시 실패하도록 설계(M3). `acceptance.md`에 제안 변조 거부 전용 AC로 테스트 |
| **Oracle `autoCommit` 기본값 `false`로 인한 조용한 데이터 손실** | 실행 성공 응답을 받았음에도 실제로는 커밋되지 않아, 연결 종료 시 변경이 사라짐 | Oracle adapter의 `executeApprovedWrite`에 명시적 `{ autoCommit: true }` 전달(M6, §2.5). 내구성(durability) 검증 AC로 "실행 후 재조회 시 보임"을 직접 테스트 |
| **단일 사용 집행이 프로세스 로컬 메모리 상태에 의존 — 멀티 프로세스(GUI+MCP 동시 실행) 환경에서 동일 제안의 중복 실행 가능** | 여러 프로세스가 각자 독립적으로 같은 제안을 "소비되지 않음"으로 보고 중복 실행할 위험(§2.4) | MVP 범위로 명시적으로 한정(spec.md §5 "동시성 범위", §6 범위 제외와 연계). 코드에 `@MX:DEBT`로 표기 — `@MX:CEILING`: 단일 프로세스·단일 `Connector` 인스턴스 생존 기간 내에서만 안전, `@MX:UPGRADE`: 멀티 프로세스 동시 승인 지원이 요구될 때(예: GUI+MCP 동시 운용이 실제 요구사항이 되는 시점) 공유 저장소(예: 파일 락, 로컬 DB) 기반으로 교체 |
| **승인 토큰 생성에 암호학적으로 약한 난수(`Math.random()` 등)를 사용 — 토큰 추측 가능** | 승인 없이도 유효한 토큰을 추측해 실행을 성공시킬 위험 | `node:crypto`의 `randomBytes`를 `secretKey` 생성에 사용하고, HMAC 비교는 `timingSafeEqual`로 상수 시간 비교(타이밍 공격 완화)(M3) |
| **`proposeWrite`의 쓰기 문 분류기가 읍기 전용 경계(`isReadOnlyQuery`)와 반대 방향으로 허술하게 구현되어, 실제로는 스택된(stacked) 다중 문장을 단일 문장으로 오판** | 하나의 승인으로 여러 문장이 실행되어 승인 범위를 벗어남 | `writeStatementGuard.ts`가 `readOnlyGuard.ts`와 동일한 "세미콜론 분리 후 단일 비공백 segment인지" 검증을 그대로 재구현(복사가 아니라 독립 구현, REQ-013)하여 스택된 문장을 거부(M2). `acceptance.md`에 전용 AC로 테스트 |
| **core-only 범위 결정(§2.1)이 "MCP/GUI로 당장 노출하지 않음"을 의미하는데, 사용자가 이미 승인 UI를 기대할 수 있음** | 기대와 실제 범위의 불일치로 인한 재작업 요청 | `spec.md` §6 "Out of Scope — MCP 도구 노출" / "Out of Scope — GUI 승인 다이얼로그"에 결정과 근거를 명시하고, 이 plan.md §2.1에서 사유를 상세히 기록. 후속 SPEC 후보로 명시적으로 남김 |

## 6. Core-vs-MCP 결정 요약 (명시적 재확인)

**결정: core-only.** `packages/core/src/safety/` + `packages/connector-postgresql` + `packages/connector-oracle`에만 신규 코드를 추가하며, `packages/mcp-server`와 GUI 패키지(아직 존재하지 않음)는 이 SPEC에서 수정하지 않는다. 사유는 §2.1에 상세 기술. 요약하면 — (1) 기존 레이어링 관례(DB-001→API-002, DB-003→API-004) 유지, (2) 쓰기 노출에 필요한 추가 설계 결정(2개 MCP 도구로 쪼갤지, GUI 승인 UX 모양)을 core 안전 불변식이 안정화되기 전에 섞지 않기 위함, (3) 패키지 영향 범위를 core 레이어로 좁혀 과도한 형식화를 피하기 위함(`spec-workflow.md` § SPEC Complexity Tier의 LEAN 원칙). **Tier 분류 참고**: 이 core-only 범위 결정과는 별개로, 이 SPEC의 실제 Tier 분류는 REQ 원자성 분리(D1~D3, HISTORY v0.1.1/v0.1.3)로 REQ 총수가 Tier M 상한을 초과해 **Tier L로 격상**되었다(HISTORY v0.1.2). 즉 Tier 격상은 REQ 개수에 의한 것이며, 이 §6의 core-only 범위 결정 자체는 격상 이후에도 바뀌지 않는다.

**추가로 명시적 재확인: 롤백/undo 미구현.** `interview.md` Round 8은 자동 롤백이 선택되지 않은 대안이었음을 명시한다. 이 SPEC은 어떤 형태의 실행 후 되돌리기 메커니즘도 구현하지 않으며, 이것은 누락이 아니라 결정이다(REQ-017, spec.md §6 "Out of Scope — 롤백/실행 취소").

## 7. 작업 분해 구조 (Task Decomposition) — 기계적 배치 목록

- `packages/core/src/connector/Connector.ts` — `WriteProposal`, `WriteExecutionResult`, `ExecuteWriteOutcome` 타입 + `Connector.executeApprovedWrite` 시그니처 추가 (§2.2, §M1/M4)
- `packages/core/src/errors/ConnectorError.ts` — `ConnectorErrorReason`에 4개 사유 추가 (§M1)
- `packages/core/src/safety/writeStatementGuard.ts` (신규) — `isWriteStatement`, `assertWriteStatement`, `NotAWriteStatementError` (§M2)
- `packages/core/src/safety/writeProposalGate.ts` (신규) — `proposeWrite`, HMAC 기반 토큰 바인딩, TTL 처리 (§M3, §M7)
- `packages/connector-postgresql/src/PostgresConnector.ts` — `executeApprovedWrite` 구현 (§M5)
- `packages/connector-oracle/src/OracleConnector.ts` — `executeApprovedWrite` 구현 + 명시적 `autoCommit` (§M6)

## 8. 참고 / 연관 SPEC

- `SPEC-DB-001` (선행, 완료) — `Connector`/`ConnectorError` 재사용 대상. §6의 "쓰기 안전장치 SPEC" 이양처가 바로 이 SPEC.
- `SPEC-DB-003` (계보상 무관) — 교차 질의 병합 패턴(동시 실행, partial failure 구조화 에러)이 참고가 되었으나 기술적 의존은 없음.
- (미생성) 후속 MCP 노출 SPEC (가칭 `SPEC-API-006` 이상) — 본 SPEC의 core API가 안정화된 뒤, `propose_write`/`execute_approved_write` 류 MCP 도구 노출 여부/모양을 다룰 후보.
- (미생성) 독립 실행 GUI SPEC (`product.md` §3.5) — 실제 승인 다이얼로그 UX가 다뤄질 후보.
