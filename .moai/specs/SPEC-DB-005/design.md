# SPEC-DB-005 설계 문서 (design.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-020), `plan.md` (구현 계획 §2 핵심 설계 결정·§5 위험 분석), `acceptance.md` (인수 기준), `research.md` (코드베이스 리서치)
>
> 본 문서는 Tier L 격상(v0.1.2)에 따라 신설되었다. `plan.md` §2(핵심 설계 결정)와 §5(위험 분석)에 이미 확정되어 있던 네 가지 아키텍처 결정을 Tier L 설계 문서 형식으로 **승격(elevate)**한 것이며, 새로운 설계 판단을 추가하지 않는다 — 각 절은 `plan.md`의 대응 절을 인용하고, 대안 비교와 설계 근거를 더 상세히 풀어쓴다.
>
> v0.1.3: spec.md REQ-007/REQ-010 분리(D1/D2)에 따라 아래 REQ 인용을 갱신했다.

## 1. 개요

본 SPEC은 `packages/core`에 승인-후-실행(approval-before-execution) 쓰기 안전장치를 추가한다. 이 설계 문서는 다음 네 가지 변경 가능성 높은 결정을 다룬다 — 우선순위는 되돌리기 어려운(변경 영향도 높은) 결정을 먼저, 기계적 결정을 뒤에 배치하는 `plan.md` §2의 순서를 그대로 따른다.

| # | 결정 영역 | 변경 영향도 | plan.md 대응 절 |
|---|---|---|---|
| D1 | 2단계(propose → confirm) API 형태 | 높음 | §2.1, §2.2 |
| D2 | 승인 토큰 바인딩 — 제안 내용에 묶인 키드 해시(HMAC) | 높음 (TOCTOU 방지 핵심) | §2.3 |
| D3 | 단일 사용(single-use)·TTL 추적 — 프로세스 로컬 메모리 | 중간 | §2.4 |
| D4 | Oracle `autoCommit` 명시적 처리 | 높음 (조용한 데이터 손실 위험) | §2.5 |

## 2. 결정 D1 — 2단계(propose → confirm) API 설계

### 2.1 채택한 설계

`packages/core`는 DDL/DML 실행에 도달하는 경로를 정확히 두 단계로 분리한다:

1. **`proposeWrite(sql, options?)`** — 엔진에 연결되지 않은 순수 함수. 입력 SQL이 단일 DDL/DML 문인지 분류하고, 유효하면 그 문장 텍스트·고유 식별자·승인 토큰·만료 시각을 포획한 불변 `WriteProposal` 객체를 반환한다. I/O를 수행하지 않는다.
2. **`executeApprovedWrite(proposal, approvalToken)`** — `Connector` 인터페이스의 새 메서드(모든 adapter가 구현). 제안 객체 전체와 승인 토큰을 받아, 토큰이 그 제안에 대해 유효할 때만 제안에 포획된 SQL을 실행한다.

이 둘을 모두 거치지 않고 DDL/DML이 실행되는 단일 호출 경로는 존재하지 않는다(REQ-003, REQ-004, REQ-015, REQ-016).

### 2.2 대안 비교

| 대안 | 거부/채택 이유 |
|---|---|
| **단일 호출 쓰기 함수**(`executeWrite(sql)` 하나, 내부에서 사람 승인을 기다림) | 거부. `product.md` §3.4·`interview.md` Round 8이 요구하는 것은 "승인이라는 별도 단계가 호출 경계에 명시적으로 드러나야 한다"는 것이다. 단일 함수 안에 승인 대기를 숨기면 호출자(향후 MCP 도구, GUI)가 그 대기 시점과 승인 UX를 통제할 수 없다 |
| **엔진 지식을 가진 `proposeWrite`**(예: `Connector` 인스턴스를 받아 미리 실행 계획을 검증) | 거부. 제안 생성은 "이 SQL이 쓰기 문인가"라는 엔진 중립 질문만 답한다 — 기존 `isReadOnlyQuery`가 완전히 엔진 중립인 것과 동일한 전제(§3 참조). 엔진 지식을 섞으면 제안 생성 단계에서 이미 연결이 필요해지고, 연결 없이 제안을 사전에 만들어 둘 수 없다 |
| **두 단계를 모두 `Connector` 메서드로**(예: `connector.proposeWrite()` + `connector.executeApprovedWrite()`) | 거부. `proposeWrite`를 `Connector` 메서드로 만들면 "어느 엔진에 제안할 것인가"라는 불필요한 질문이 생긴다 — 제안은 엔진과 무관하므로, 분류 단계는 모듈 수준 함수로 유지하고 실행 단계만 `Connector` 메서드로 둔다(§2.2 `plan.md` 결정과 동일) |
| **배치(batch) API로 설계**(한 번에 여러 문장을 propose) | 거부. §6 범위 제외("배치/다중 문장 쓰기")에 명시된 대로, MVP는 정확히 하나의 연결된 `Connector`에 대한 단일 문장만 다룬다. 배치는 승인 UX·부분 실패 처리 등 훨씬 많은 결정을 요구하므로 후속 SPEC으로 미룬다 |

### 2.3 배치 위치

`proposeWrite`와 그 분류기(classifier)는 `packages/core/src/safety/`에 `readOnlyGuard.ts`의 형제 파일로 추가한다 — 읽기 전용 경계와 같은 범주(안전 게이트)이기 때문이다.

- `packages/core/src/safety/writeStatementGuard.ts` — `isWriteStatement(sql)` / `assertWriteStatement(sql)` / `NotAWriteStatementError`. `readOnlyGuard.ts`의 구조(주석 스트리핑 → 단일 문장 검증 → 금지/허용 키워드 검사)를 그대로 따르되, 허용 기준이 반전된다(§3.2 `research.md` 참조). `readOnlyGuard.ts` 파일 자체는 이 SPEC에서 한 줄도 수정하지 않는다(REQ-013).
- `packages/core/src/safety/writeProposalGate.ts` — `WriteProposal`/`ProposeWriteOutcome` 타입, `proposeWrite(sql, options?)` 함수, 토큰 바인딩 로직(D2).

## 3. 결정 D2 — 승인 토큰을 "제안 내용에 묶인 키드 해시"로 설계 (TOCTOU 방지)

### 3.1 문제

제안 생성과 승인 실행 사이에 제안의 SQL이 바뀌면 어떻게 되는가? 이것이 설계에서 가장 중요한 질문이며, time-of-check-to-time-of-use(TOCTOU) 취약점의 교과서적 형태다 — "사람이 승인한 것"(검사 시점의 SQL)과 "실제로 실행되는 것"(사용 시점의 SQL)이 달라질 수 있다면, 승인-후-실행 정책 전체의 신뢰 기반이 무너진다.

### 3.2 거부된 대안 — 식별자(id)에만 묶인 토큰

승인 토큰을 제안 식별자(id)에만 묶인 무작위 불투명 값(예: `randomBytes(32)`를 생성해 `Map<id, token>`에 저장)으로 설계하는 방식.

- **메커니즘**: `executeApprovedWrite`는 "전달된 토큰이 이 id에 대해 저장된 토큰과 일치하는가"만 검증한다.
- **실패 모드**: 호출자가 (같은 id, 같은 토큰을 유지한 채) 제안 객체의 `.sql` 필드를 변형해 전달하면, 토큰 검증은 통과하지만 실제로 실행되는 SQL은 승인 당시의 SQL이 아니다 — id 기반 토큰은 "내용이 바뀌었는가"를 전혀 알지 못한다.
- **거부 이유**: 이것이 바로 REQ-002/REQ-004가 금지하려는 TOCTOU 취약점이며, `acceptance.md` AC-004("제안 내용 변조 후 원래 토큰으로 실행 시도")가 검증 대상으로 삼는 공격 시나리오다.

### 3.3 채택한 설계 — 내용에 묶인 키드 해시(HMAC)

승인 토큰을 `proposeWrite` 호출 시점에 다음과 같이 계산한다:

```
approvalToken = HMAC(secretKey, id + "|" + sql + "|" + expiresAt)
```

- `secretKey`: `packages/core` 프로세스 시작 시 1회 생성되는 모듈 비공개 값(`node:crypto`의 `randomBytes`). `WriteProposal` 객체 바깥에 머물며 절대 외부로 노출되지 않는다.
- `executeApprovedWrite`는 전달받은 토큰을 그대로 신뢰하지 않는다 — 전달받은 `proposal` 객체의 `id`/`sql`/`expiresAt`로부터 **동일한 HMAC을 재계산**하여 전달된 토큰과 비교한다(상수 시간 비교, `timingSafeEqual`).

### 3.4 효과 및 대안 비교표

| 설계 | 내용 변조 감지? | 완전 위조된 제안(실제 `proposeWrite`를 거치지 않은 임의 객체) 감지? | 채택 여부 |
|---|---|---|---|
| id 전용 무작위 토큰 | 아니오 (§3.2) | 아니오 — id/토큰 쌍을 추측하거나 가로채면 통과 | 거부 |
| **내용-바인딩 HMAC** (채택) | **예** — `sql`/`id`/`expiresAt` 중 한 글자라도 바뀌면 재계산된 HMAC이 원래 토큰과 불일치 → `approval_token_mismatch`(REQ-010, REQ-019) | **예** — `secretKey`를 모르는 호출자는 유효한 토큰을 위조할 수 없음 | **채택** |
| 비대칭 서명(예: RSA/Ed25519) | 예 | 예 | 거부 — 단일 프로세스 내 신뢰 경계(동일 프로세스가 생성·검증 모두 수행)에서는 공개키 암호화가 제공하는 "검증자는 서명자가 아니어도 됨" 속성이 불필요한 복잡도를 추가할 뿐이다. HMAC이 동일한 보장(내용-바인딩, 위조 방지)을 더 적은 코드로 제공 |

핵심: 토큰이 "제안의 식별자"에 묶인 것이 아니라 "제안의 **내용**"에 묶인 것이라는 점이 설계의 핵심이며, 이것이 spec.md REQ-002의 "제안에 포획된 SQL만 실행하며, 호출자가 별도로 전달하는 SQL을 받지 않는다"를 암묵적 약속이 아니라 암호학적으로 검증 가능한 사실로 만든다. `acceptance.md` AC-004로 직접 테스트한다.

## 4. 결정 D3 — 단일 사용(single-use) 집행 위치와 그 명시적 한계

### 4.1 설계

HMAC 검증은 "이 제안+토큰 조합이 변조되지 않았는가"만 증명하며 멱등적으로 항상 같은 값을 재계산하므로, "이미 한 번 실행되었는가"는 별도로 추적해야 한다.

채택한 설계: 각 `Connector` adapter **인스턴스**가 인스턴스 내부의 메모리 상태(소비된 제안 id의 `Set<string>`)로 "이미 실행된 제안"을 추적한다. `connect()`로 새 인스턴스가 생성될 때마다 초기화되며, `disconnect()` 이후 유지할 필요는 없다.

### 4.2 명시적으로 공개된 한계 (@MX:DEBT)

이것은 의도적으로 선택된 MVP 범위 한정이며, 숨겨진 결함이 아니라 **명시된 결정**이다:

- **한계**: 여러 프로세스(예: GUI 프로세스와 MCP 서버 프로세스가 동시에 떠 있는 경우)가 같은 제안 객체를 공유해 양쪽에서 각각 한 번씩 실행을 시도하는 시나리오는 이 메커니즘으로 막히지 않는다 — 각 프로세스가 독립된 메모리 상태를 가지기 때문이다.
- **범위 선언**: `spec.md` §5 "동시성 범위"가 이 한계를 비기능 제약으로 명시한다.
- **코드 표기 계획**: 구현 시 해당 로직에 다음 형태의 마커를 부착한다(`.claude/rules/moai/workflow/mx-tag-protocol.md` @MX:DEBT 규약):

  ```
  // @MX:DEBT: single-use 추적이 Connector 인스턴스의 프로세스-로컬 메모리(Set<string>)에만 의존
  // @MX:CEILING: 단일 프로세스·단일 Connector 인스턴스 생존 기간 내에서만 안전
  // @MX:UPGRADE: 멀티 프로세스 동시 승인 지원이 실제 요구사항이 될 때(예: GUI+MCP 동시 운용) 공유 저장소(파일 락, 로컬 DB 등) 기반으로 교체
  ```

- **왜 지금 해결하지 않는가**: 멀티 프로세스 공유 저장소 설계(파일 락 프로토콜, 로컬 DB 스키마, 프로세스 간 동기화)는 이 SPEC의 핵심 질문(승인 없이는 쓰기가 실행되지 않는다)과 독립적인, 훨씬 무거운 결정이다. core API의 MVP 사용 패턴이 안정화되기 전에 이 결정을 섞으면 과도한 조기 설계(premature design)가 된다.

## 5. 결정 D4 — Oracle `autoCommit` 기본값 처리

### 5.1 위험

`research.md` §4에서 확인한 바와 같이, 기존 `OracleConnector.executeReadQuery`는 `connection.execute(sql)`을 추가 옵션 없이 호출한다 — 조회이므로 커밋 여부가 결과에 영향을 주지 않기 때문이다. 그러나 `node-oracledb`는 **`autoCommit` 기본값이 `false`**다. `executeApprovedWrite`가 동일한 패턴(`connection.execute(proposal.sql)`만 호출)을 그대로 따르면, DDL/DML이 실행은 되지만 **커밋되지 않아 연결이 닫히거나 다음 작업이 수행될 때 조용히 롤백될 위험**이 있다. 이것은 "실행 성공 응답을 받았다"는 애플리케이션 레벨의 관찰과 "실제로 데이터베이스에 영속되었다"는 사실이 분리될 수 있는, 조용한 데이터 손실(silent data loss) 위험이다.

### 5.2 채택한 설계

Oracle adapter의 `executeApprovedWrite`는 `connection.execute(proposal.sql, [], { autoCommit: true })`처럼 **명시적으로 `autoCommit: true`를 전달**한다.

### 5.3 PostgreSQL과의 비대칭

`PostgresConnector`가 사용하는 `pool.query`는 명시적 `BEGIN` 블록 밖에서 기본적으로 자동 커밋되므로 이 문제가 없다 — 두 엔진이 커밋에 대해 서로 다른 기본값을 갖는다는 사실 자체가 설계상 주목해야 할 지점이며, Oracle adapter 코드에 `@MX:NOTE`로 남긴다.

### 5.4 검증

이 위험은 코드 리뷰만으로 충분히 검증되지 않는다 — "실행 성공 응답을 받았다"는 것과 "실제로 커밋되어 다음 조회에서 보인다"는 것은 별개이며, 반드시 런타임으로 확인해야 한다. `acceptance.md` AC-010(Oracle 커밋 내구성)이 이를 직접 테스트한다: 삽입 후 동일(또는 새) 연결로 `executeReadQuery`를 다시 호출해 방금 삽입된 행이 실제로 보이는지 확인한다.

## 6. 설계가 명시적으로 다루지 않는 것

이 설계 문서가 다루는 네 가지 결정(D1~D4)은 모두 `packages/core`와 그 엔진 adapter 내부에 한정된다. 다음은 설계 범위 밖이며 `spec.md` §6 Out of Scope에서 별도로 다룬다 — 여기서는 설계 결정 간 경계를 명확히 하기 위해 재확인만 한다:

- MCP 도구 노출 형태 (`spec.md` §6, `plan.md` §2.1) — core API가 안정화된 이후의 별도 설계 결정
- GUI 승인 다이얼로그 UX — 사람에게 제안을 보여주고 입력을 받는 방식은 이 코어 레이어의 소비자가 결정
- 롤백/undo 메커니즘 — `interview.md` Round 8에서 이미 명시적으로 배제된 대안(REQ-017)

## 7. 참고

- `plan.md` §2.1~§2.5 (핵심 설계 결정 원문), §5 (위험 분석 및 완화책 표)
- `research.md` §2~§5 (본 설계 결정이 근거로 삼은 코드베이스 사실)
- `spec.md` §4~§6 (요구사항·비기능 제약·범위 제외)
