---
id: SPEC-DB-005
title: "쓰기 승인 게이트 — DDL/DML 제안·승인·실행 2단계 API (Oracle + PostgreSQL)"
version: "0.1.4"
status: in-progress
created: 2026-12-10
updated: 2026-12-11
author: ircp
priority: P0
phase: "v0.3.0"
module: "packages/core"
lifecycle: spec-anchored
tags: "database, write, ddl, dml, approval, safety, oracle, postgresql, core"
issue_number: 0
depends_on: [SPEC-DB-001]
tier: L
---

## HISTORY

### v0.1.0 (2026-12-10)

- 최초 작성 (draft). `product.md` §3.4 "안전장치 하의 AI 쓰기(AI-assisted safe write)"와 `interview.md` Round 8의 확정 결정("모든 쓰기 작업(DDL/DML)은 실행 전 사람 승인 필수 — 자동 롤백이나 '쓰기 기능을 다음 단계로 미루는' 대안은 선택되지 않음, 가장 안전한 옵션을 그대로 선택함")을 구현 대상으로 삼는다.
- `SPEC-DB-001/spec.md` §6 "Out of Scope — 쓰기 작업 및 승인/롤백 플로우"에서 "향후 별도의 '쓰기 안전장치 SPEC'에서 다룬다"고 명시적으로 이양한 공백을 메운다.
- `SPEC-DB-001`이 정의한 `Connector`/`ConnectorError`/`isReadOnlyQuery` 등 기존 타입·안전장치를 그대로 재사용하며 재정의하지 않는다. `SPEC-DB-001`은 `status: completed`.
- 작성자: ircp
- 상태: draft — 아직 코드 구현 없음.

### v0.1.1 (2026-12-10)

- plan-auditor 심사 결과(FAIL, 0.75 / Tier M 기준 0.80)에 따른 보강.
- **D1 (REQ-007 대응 AC 부재)**: `proposeWrite`를 옵션 없이 호출했을 때 시스템 기본 TTL이 적용되는 경로를 검증하는 AC가 없었다. `acceptance.md`에 AC-011을 신설해 해소했다(REQ-008 — 재번호 후 번호, 아래 참조).
- **D2 (REQ-015 대응 AC 부재)**: 명시적 TTL이 시스템 상한을 초과할 때 clamp되는 경로를 검증하는 AC가 없었다. `acceptance.md`에 AC-012를 신설해 해소했다(REQ-018 — 재번호 후 번호).
- **D3 (MP-1 위반)**: REQ-003·REQ-012·REQ-013이 서로 다른 문법적 주체(예: "THE SYSTEM" vs "packages/core", 또는 "THE SYSTEM" vs "executeReadQuery의 경계")를 가진 복수의 SHALL/SHALL NOT 단언을 한 REQ-ID에 묶고 있었다. 세 요구사항을 각각 단일-주체·단일-SHALL REQ-ID 2개로 분리하고, 전체 REQ 번호를 공백 없이 순차 재부여했다: 기존 REQ-001~REQ-015 → 신규 REQ-001~REQ-018. 구-신 매핑:
  - REQ-001, REQ-002 불변
  - 구 REQ-003 → 신 REQ-003(주체: THE SYSTEM) + REQ-004(주체: packages/core)
  - 구 REQ-004~REQ-011 → 신 REQ-005~REQ-012 (내용 불변, 번호만 2씩 하향 이동)
  - 구 REQ-012 → 신 REQ-013(주체: THE SYSTEM) + REQ-014(주체: executeReadQuery의 경계)
  - 구 REQ-013 → 신 REQ-015(주체: THE SYSTEM) + REQ-016(주체: packages/core)
  - 구 REQ-014 → 신 REQ-017, 구 REQ-015 → 신 REQ-018 (내용 불변)
- **D4 (선택, 미적용)**: REQ-006·REQ-009도 동일-주체 복수 SHALL/SHALL NOT 결합을 갖고 있어 분리 후보였으나, D3 분리만으로 REQ 총수가 이미 18개가 되어 Tier M 요구사항 상한(16개, `.claude/rules/moai/workflow/spec-workflow.md` § SPEC Complexity Tier)을 2개 초과했다. D4까지 적용하면 20개로 초과분이 더 커지므로, 이번 보강에서는 적용하지 않고 아래 "Tier 상한 초과" 각주로 남긴다.
- **D5 (선택, 미적용)**: AC-012·AC-013(재번호 후 AC-014·AC-015)의 코드 리뷰 전용 검증에 스크립트 검증을 추가하는 안은 이번 보강에서 적용하지 않았다 — 기존 코드 리뷰 방식을 유지한다.
- **D6**: 조치 불필요(원 심사 확인) — 변경 없음.
- `acceptance.md`의 모든 AC 소속 REQ 인용과 `plan.md`의 모든 REQ 인용을 신규 REQ 번호에 맞춰 갱신했다.

**Tier 상한 초과 — 공개된 잔여 위험**: 본 개정으로 REQ 총수가 18개가 되어 Tier M 상한(16개)을 2개 초과한다. 새로운 기능 범위 추가가 아니라, D3(원 심사가 지시한 원자성 분리)에서 기계적으로 발생한 결과다. 사용자 판단이 필요한 후속 결정 후보: (a) Tier L로 격상, (b) 이 SPEC을 쪼갠다, (c) 이번 분리에 한해 상한 초과를 명시적으로 승인하고 유지한다. 이번 보강은 (c)로 진행했으며, (a)/(b) 여부는 사용자 확인 대기 상태로 남긴다.

### v0.1.2 (2026-12-10)

- **Tier 격상 — (a) 선택 확정.** v0.1.1 HISTORY가 열어둔 (a)/(b)/(c) 중 사용자(오케스트레이터 경유)가 (a)를 선택: REQ 18개(Tier M 상한 16개 초과분 2개)를 쪼개지 않고, 이 SPEC을 통째로 **Tier M → Tier L**로 격상한다. REQ/AC 내용 재작성이 아니라 분류 형식화(classification formalization)이며, D3 분리로 생긴 원자성 개선(REQ-003/012/013 분리)을 되돌리지 않는다는 전제를 그대로 유지한다.
- `spec.md` frontmatter `tier: M` → `tier: L`로 변경.
- Tier L 아티팩트 집합(`.claude/rules/moai/workflow/spec-workflow.md` § SPEC Complexity Tier)에 맞춰 `design.md`(아키텍처/설계결정 문서)와 `research.md`(코드베이스 리서치 근거 문서)를 신설한다. 두 문서는 `plan.md` §2(핵심 설계 결정)·§5(위험 분석)에 이미 확정된 내용을 Tier L 형식으로 승격(elevate)한 것이며, 새로운 설계 판단을 추가하지 않는다.
- `progress.md` §E.1의 `artifacts:` 라인을 Tier L 5-파일 집합(spec.md, plan.md, acceptance.md, design.md, research.md)으로 갱신한다.
- REQ-001~REQ-018 및 AC-001~AC-015 본문은 이번 개정에서 변경하지 않는다 — v0.1.1의 REQ 재번호·분리 결과를 그대로 유지한다.

### v0.1.3 (2026-12-10)

- plan-auditor 심사 결과(FAIL, Tier L 기준) — MP-2(단일-주체·단일-SHALL 원자성) 위반에 따른 보강.
- **D1 (blocking, critical — REQ-007 복합 단언 분리)**: REQ-007이 "WHEN ... THE SYSTEM SHALL return a structured `not_a_write_statement` error **and** SHALL NOT produce a write proposal"처럼 하나의 REQ-ID 안에 긍정 단언(이벤트 기반, SHALL)과 부정 단언(금지, SHALL NOT)을 함께 묶고 있었다. 긍정 단언만 남긴 신규 REQ-007(4.2 이벤트 기반)과, 부정 단언을 분리한 신규 REQ-018(4.4 금지 요구사항)으로 나눴다.
- **D2 (blocking, critical — REQ-010 복합 단언 분리)**: REQ-010이 "WHILE ... THE SYSTEM SHALL reject the call with a structured `approval_token_mismatch` error **and** SHALL NOT execute any statement"처럼 하나의 REQ-ID 안에 긍정 단언(상태 기반, SHALL)과 부정 단언(금지, SHALL NOT)을 함께 묶고 있었다. 긍정 단언만 남긴 신규 REQ-010(4.3 상태 기반)과, 부정 단언을 분리한 신규 REQ-019(4.4 금지 요구사항)으로 나눴다.
- D1/D2 분리는 v0.1.1 D3가 REQ-003/REQ-012/REQ-013에 적용한 것과 동일한 패턴(단일-주체·단일-SHALL REQ-ID로의 분리)이다.
- 전체 REQ 번호를 공백 없이 순차 재부여했다: 기존 REQ-001~REQ-018(18개) → 신규 REQ-001~REQ-020(20개, Tier L 상한 25개 이내). 구-신 매핑:
  - REQ-001~REQ-006 불변
  - 구 REQ-007 → 신 REQ-007(긍정, 주체: THE SYSTEM, 4.2) + 신 REQ-018(부정, 주체: THE SYSTEM, 4.4)
  - REQ-008~REQ-009 불변
  - 구 REQ-010 → 신 REQ-010(긍정, 주체: THE SYSTEM, 4.3) + 신 REQ-019(부정, 주체: THE SYSTEM, 4.4)
  - REQ-011~REQ-017 불변
  - 구 REQ-018(Optional, TTL 상한 clamp) → 신 REQ-020 (내용 불변, 번호만 이동)
- `acceptance.md`의 AC-003·AC-004(구 REQ-010 인용)와 AC-007·AC-008(구 REQ-007 인용)·AC-012(구 REQ-018 인용)의 REQ 인용을 신규 번호(및 분리된 부정-단언 REQ)에 맞춰 갱신했다 — 이들 AC는 이미 Then 절에서 "에러가 반환된다"(긍정)와 "실행/제안이 발생하지 않는다"(부정) 양쪽을 함께 검증하고 있었으므로, 새로운 테스트 작성이 아니라 REQ 인용 갱신만 수행했다.
- `plan.md`/`design.md`/`research.md`의 REQ 인용도 동일하게 갱신했다.
- **D3 (선택, 문서 정확성 — v0.1.1 D4 각주 오류 정정)**: v0.1.1 HISTORY의 D4 각주(위 참조)가 "분리 후보였으나 미적용"된 복합 REQ로 **REQ-006·REQ-009**를 지목했으나, 이는 오기(誤記)다. 실제로 복합 단언(SHALL + SHALL NOT)을 갖고 있던 것은 **REQ-007·REQ-010**이며, 바로 이번 v0.1.3에서 분리한 그 두 REQ다. v0.1.1 HISTORY 원문은 "기록을 소급 수정하지 않는다"는 원칙에 따라 그대로 두며, 이 항목으로 정정 사실만 남긴다. (REQ-006·REQ-009는 단일 주체·단일 SHALL 단언이며 분리 후보가 아니었다 — 실제 검토 대상은 항상 REQ-007·REQ-010이었다.)
- **D4**: 조치 불필요(원 심사 확인) — REQ-001/REQ-002가 함수 시그니처(`proposeWrite`, `executeApprovedWrite`)를 그대로 명명하는 것은 `SPEC-DB-001` 선례와 일관되며 결함이 아니다. 변경 없음.

### v0.1.4 (2026-12-10)

- plan-auditor 심사 결과(FAIL, `.moai/reports/plan-audit/SPEC-DB-005-review-1.md`) — MP-2(GEARS 패턴 준수) 위반에 따른 보강.
- **D1 (blocking, critical — REQ-020 레거시 EARS "Optional" 패턴 사용)**: REQ-020이 `WHERE a caller supplies an explicit expiry option ...`처럼 `WHERE` 키워드를 호출자의 런타임 이벤트(캐퍼빌리티 게이트/기능 플래그/정적 설정이 아님)에 사용하고 있었다. 이는 GEARS에서 재정의된 `Where` 패턴(캐퍼빌리티 게이트 전용)이 명시적으로 배제하는 레거시 EARS "Optional Feature" 의미이며, 6개월 하위호환 유예 기간도 2026-11-22에 이미 종료되었다. 트리거가 "호출자가 명시적 만료 옵션을 전달한다"는 이벤트이므로, `WHEN`(이벤트 기반) 패턴으로 재작성했다 — 요구사항 내용(만료 상한 clamp 동작) 자체는 변경하지 않았다.
- `### 4.5 Optional Requirements (선택 요구사항)` 섹션 헤딩을 제거했다 — 레거시 EARS "Optional" 카테고리 명칭을 더 이상 쓰지 않으며, 재작성된 REQ-020(이제 이벤트 기반)을 `### 4.2 Event-driven Requirements`로 이동했다. REQ-020이 §4.5의 유일한 항목이었고 다른 문서가 "§4.5"를 직접 인용하지 않음을 확인한 뒤 섹션을 접었다(분리 유지가 필요한 의존성 없음).
- `acceptance.md` AC-012 및 `plan.md` M7의 REQ-020 인용은 번호·내용 변경이 없으므로(섹션 소속만 변경) 추가 수정이 필요하지 않았다. AC-012의 Given/When/Then 본문은 변경하지 않았다.

---

## 1. 개요 (Overview)

DBMind의 원래 지향점(kordoc에서 이어지는 발상)은 AI가 데이터베이스를 **읽을 뿐 아니라 쓸 수 있는** 것이다 — 그러나 지금까지의 모든 SPEC(`SPEC-DB-001`, `SPEC-API-002`, `SPEC-DB-003`, `SPEC-API-004`)은 의도적으로 읽기 전용(read-only)이었다. `SPEC-DB-001/spec.md` §6은 쓰기 실행·승인 흐름·롤백을 명시적으로 범위 밖으로 남기며 "향후 별도의 '쓰기 안전장치 SPEC'"으로 이양했다. 본 SPEC이 바로 그 SPEC이다.

`product.md` §3.4와 `interview.md` Round 8에서 쓰기 안전장치의 정책은 이미 확정되었다: **모든 쓰기 작업(DDL/DML)은 실행 전 사람의 승인을 반드시 거쳐야 한다** — 자동 실행이나 자동 롤백이 아니라, 변경 내용을 먼저 보여주고 사용자가 승인해야만 실제 DB에 반영되는 구조다. Round 8은 "자동 롤백 기능이나 '쓰기 기능을 다음 단계로 미루는' 대안은 선택되지 않음 — 가장 안전한 옵션을 그대로 선택함"이라고 명확히 기록한다. 즉 이 SPEC의 안전장치는 **승인-후-실행(approval-before-execution)** 하나이며, 실행 후 되돌리는 메커니즘(트랜잭션 롤백, 백업 기반 undo)을 구현 대상으로 삼지 않는다.

본 SPEC은 **`packages/core` 라이브러리 레이어**에 이 정책을 기계적으로 강제하는 2단계(two-phase) API를 추가한다: (1) `proposeWrite(sql)` — 후보 SQL 문을 DDL/DML 쓰기 문으로 분류하고, 그 문장 자체를 불변으로 포획한 "쓰기 제안(write proposal)"을 생성한다. (2) `executeApprovedWrite(proposal, approvalToken)` — 그 제안과 정확히 일치하는 승인 토큰이 주어졌을 때만, 제안에 포획된 바로 그 SQL 문을 실제로 실행한다. "승인(approval)"의 **사용자 경험**(CLI 프롬프트, GUI 승인 다이얼로그, MCP 클라이언트 확인)은 아직 존재하지 않으며 이 SPEC의 범위가 아니다 — 하지만 **승인 없이는 어떤 쓰기도 실행될 수 없다는 안전 불변식**은 이 코어 레이어에서 지금 바로 기계적으로 강제된다. 향후 어떤 승인 UI가 만들어지든, 그 UI가 할 수 있는 일은 정확히 "`proposeWrite`가 반환한 제안과 토큰을 사람에게 보여주고, 사람이 승인하면 그 값 그대로 `executeApprovedWrite`를 호출하는 것" 뿐이다.

## 2. 용어 정의 (Glossary)

| 용어 | 정의 |
|---|---|
| Write proposal (쓰기 제안) | `proposeWrite` 호출로 생성되는, 제안된 SQL 문 텍스트 자체·고유 식별자·승인 토큰·만료 시각을 포획한 불변 객체. 이후 실행 단계는 이 객체에 포획된 SQL만 실행하며, 호출자가 별도로 전달하는 SQL 문자열을 받지 않는다 |
| Approval token (승인 토큰) | 하나의 쓰기 제안에 정확히 1:1로 묶인, 추측 불가능한 불투명 값. "이 제안이 승인되었다"는 사실을 코어 레이어에 전달하는 유일한 통로다. 제안이 생성된 이후 그 내용(SQL 문, 식별자, 만료 시각)이 변경되면 토큰 검증이 실패한다 — 즉 토큰은 승인 당시의 제안 "내용"에 묶인 것이며, 제안 "식별자"에만 묶인 것이 아니다 |
| Two-phase write gate (2단계 쓰기 게이트) | `proposeWrite` → `executeApprovedWrite`로 이어지는 두 단계 구조. 이 둘을 모두 거치지 않고 DDL/DML을 실행하는 단일 호출 경로는 존재하지 않는다 |
| Single-use consumption (단일 사용) | 하나의 쓰기 제안은 성공적으로 실행된 이후 재사용(replay)될 수 없다 — 동일한 제안으로 두 번째 `executeApprovedWrite` 호출은 거부된다 |
| Bounded expiry / TTL (유효 기간) | 쓰기 제안이 영구히 유효하지 않도록 하는 상한 시각. 만료된 제안은 토큰이 정확해도 실행을 거부당한다 |
| DDL/DML | `SPEC-DB-001/spec.md` §2의 정의를 그대로 사용한다 — Data Definition Language(CREATE/ALTER/DROP 등) / Data Manipulation Language(INSERT/UPDATE/DELETE 등). 본 SPEC에서는 모두 "쓰기 작업"으로 취급한다 |
| Read-only 경계 | `SPEC-DB-001` REQ-009가 정의한, `executeReadQuery`가 SELECT류 조회만 허용하고 DDL/DML을 거부하는 기존 안전장치. 본 SPEC은 이 경계를 변경하지 않으며, 완전히 별도의 새 경로(쓰기 게이트)를 추가한다 |
| 승인-후-실행 (approval-before-execution) | `product.md` §3.4·`interview.md` Round 8에서 확정된 유일한 쓰기 안전 정책. 자동 실행도, 실행 후 되돌리는 롤백/undo도 이 정책의 일부가 아니다 |

## 3. 범위 (In Scope) 요약

- `packages/core`에 추가되는 엔진 중립(engine-neutral) 쓰기 분류·제안 생성 함수 `proposeWrite(sql)` — 입력 SQL이 단일 DDL/DML 문인지 분류하고, 유효하면 불변 쓰기 제안을 반환한다
- `Connector` 인터페이스에 추가되는 새 메서드 `executeApprovedWrite(proposal, approvalToken)` — Oracle adapter와 PostgreSQL adapter 양쪽 모두가 구현한다
- 제안 내용(SQL 문·식별자·만료 시각)과 암호학적으로 묶인 승인 토큰 검증 — 제안 생성 후 내용이 바뀌면 토큰 검증이 실패하도록 함 (TOCTOU 방지)
- 단일 사용(single-use) 집행 — 이미 실행된 제안의 재사용을 거부
- 유효 기간(TTL) 집행 — 만료된 제안의 실행을 거부
- 기존 `executeReadQuery`/read-only 경계(`SPEC-DB-001` REQ-009)와 완전히 분리된, 병존 가능한 새 경로

## 4. EARS 요구사항 (Requirements)

> **REQ 번호 매핑 각주 (v0.1.1)**: D3 분리로 REQ-003/REQ-012/REQ-013이 각각 2개로 분리되면서 전체 번호가 재부여되었다. 구-신 매핑: REQ-001~002 불변 · 구REQ-003→신REQ-003+004 · 구REQ-004~011→신REQ-005~012(내용 불변, -2) · 구REQ-012→신REQ-013+014 · 구REQ-013→신REQ-015+016 · 구REQ-014→신REQ-017 · 구REQ-015→신REQ-018. REQ-001~REQ-018, 총 18개 — Tier M 상한(16개) 초과는 HISTORY v0.1.1 참조.
>
> **REQ 번호 매핑 각주 (v0.1.3)**: D1/D2 분리로 (v0.1.1 기준) REQ-007/REQ-010이 각각 2개로 분리되면서 전체 번호가 다시 재부여되었다. 구-신 매핑: REQ-001~006 불변 · 구REQ-007→신REQ-007(긍정)+신REQ-018(부정, 4.4 금지 요구사항으로 이동) · REQ-008~009 불변 · 구REQ-010→신REQ-010(긍정)+신REQ-019(부정, 4.4 금지 요구사항으로 이동) · REQ-011~017 불변 · 구REQ-018(Optional)→신REQ-020(내용 불변, 번호만 이동). REQ-001~REQ-020, 총 20개 — Tier L 상한(25개) 이내.

### 4.1 Ubiquitous Requirements (상시 요구사항)

- **REQ-001**: THE SYSTEM SHALL provide a `proposeWrite(sql)` operation in `packages/core` that, given a candidate SQL statement, either returns an immutable write proposal carrying the exact statement text, a unique identifier, an approval token bound to that exact content, and a bounded expiry — or returns a structured error when the statement cannot be classified as a single DDL/DML write statement.
- **REQ-002**: THE SYSTEM SHALL provide an `executeApprovedWrite(proposal, approvalToken)` method on every `Connector` adapter (Oracle, PostgreSQL) that accepts the full write-proposal object returned by `proposeWrite`, together with an approval token, and — when the token is valid for that proposal — executes only the SQL text already captured inside that proposal, never an independently supplied SQL string.
- **REQ-003**: THE SYSTEM SHALL treat `proposeWrite` and `executeApprovedWrite` as the only two public operations capable of causing a DDL/DML statement to run against a connected engine.
- **REQ-004**: `packages/core` SHALL expose no single-call write-and-execute operation that bypasses the proposal step. (구 REQ-003의 후반부 — D3 분리로 신설, 주체: `packages/core`)

### 4.2 Event-driven Requirements (이벤트 기반 요구사항)

- **REQ-005**: WHEN `executeApprovedWrite` is invoked with a proposal/token pair whose token is valid for that exact proposal, THE SYSTEM SHALL execute the proposal's captured SQL statement against the target engine and report the number of rows affected.
- **REQ-006**: WHEN an `executeApprovedWrite` call for a given proposal succeeds, THE SYSTEM SHALL record that specific proposal as consumed, so that any subsequent `executeApprovedWrite` call presenting the same proposal is rejected.
- **REQ-007**: WHEN `proposeWrite` is invoked with input that is not a single classifiable DDL/DML statement (a SELECT/WITH query, a stacked multi-statement string, or an empty/blank string), THE SYSTEM SHALL return a structured `not_a_write_statement` error. (v0.1.3 D1 분리 — 구 REQ-007의 긍정 단언만 유지; SHALL NOT 단언은 REQ-018로 분리)
- **REQ-008**: WHEN `proposeWrite` is invoked without an explicit expiry option, THE SYSTEM SHALL assign the resulting proposal a system-default bounded expiry. (acceptance.md AC-011로 검증 — v0.1.1 D1)
- **REQ-020**: WHEN a caller supplies an explicit expiry option to `proposeWrite`, THE SYSTEM SHALL honor it up to a system-enforced maximum bound, rather than always falling back to the system default. (보조 기능 — 미충족 시 릴리스 블로커 아님; §3 범위 요약의 핵심 기능 목록에는 포함되지 않음; acceptance.md AC-012로 검증 — v0.1.1 D2; v0.1.3 재번호: 구 REQ-018 → 신 REQ-020, 내용 불변; v0.1.4: 레거시 EARS "Optional"/`WHERE` 오용 수정 — `WHEN`(이벤트 기반)으로 재작성 및 §4.5 → §4.2 이동, review-1 D1 대응)

### 4.3 State-driven Requirements (상태 기반 요구사항)

- **REQ-009**: WHILE a proposal's expiry timestamp has already passed, THE SYSTEM SHALL reject any `executeApprovedWrite` call for that proposal with a structured `proposal_expired` error, regardless of whether the supplied token would otherwise be valid.
- **REQ-010**: WHILE the token supplied to `executeApprovedWrite`, or the proposal's own content, does not satisfy the binding established at proposal creation (an incorrect token, or a proposal whose captured SQL/identifier/expiry has been altered since `proposeWrite` returned it), THE SYSTEM SHALL reject the call with a structured `approval_token_mismatch` error. (v0.1.3 D2 분리 — 구 REQ-010의 긍정 단언만 유지; SHALL NOT 단언은 REQ-019로 분리)
- **REQ-011**: WHILE a proposal has already been consumed by a prior successful `executeApprovedWrite` call, THE SYSTEM SHALL reject any further `executeApprovedWrite` call for that proposal with a structured `proposal_already_consumed` error.
- **REQ-012**: WHILE a `Connector` instance is not connected, THE SYSTEM SHALL report a structured `not_connected` error from `executeApprovedWrite` rather than attempting execution — consistent with the existing behavior of `executeReadQuery` and `introspectSchema` (`SPEC-DB-001` REQ-007).

### 4.4 Unwanted Requirements (금지 요구사항)

- **REQ-013**: THE SYSTEM SHALL NOT modify, weaken, or internally reuse `isReadOnlyQuery` / `assertReadOnlyQuery` (`SPEC-DB-001` REQ-009) in implementing the write-approval path.
- **REQ-014**: `executeReadQuery`'s existing read-only boundary (established by `SPEC-DB-001` REQ-009) SHALL remain unchanged by this SPEC. (구 REQ-012의 후반부 — v0.1.1 D3 분리로 신설, 주체: `executeReadQuery`의 read-only 경계)
- **REQ-015**: THE SYSTEM SHALL NOT execute any DDL/DML statement automatically, or without a prior, content-matching, unexpired, unconsumed `proposeWrite` → `executeApprovedWrite` pair.
- **REQ-016**: `packages/core` SHALL expose no code path, flag, or parameter combination that bypasses the two-phase gate. (구 REQ-013의 후반부 — v0.1.1 D3 분리로 신설, 주체: `packages/core`)
- **REQ-017**: THE SYSTEM SHALL NOT perform, trigger, or expose any automatic rollback, undo, or compensating-transaction mechanism after an approved write executes — per `product.md` §3.4 and `interview.md` Round 8 (decided), approval-before-execution is this SPEC's sole safety mechanism, and rollback-as-safety-mechanism was explicitly not the option chosen.
- **REQ-018**: THE SYSTEM SHALL NOT produce a write proposal when the input is not a single classifiable DDL/DML statement (a SELECT/WITH query, a stacked multi-statement string, or an empty/blank string). (구 REQ-007의 후반부 — v0.1.3 D1 분리로 신설, 주체: THE SYSTEM)
- **REQ-019**: THE SYSTEM SHALL NOT execute any statement when the token supplied to `executeApprovedWrite`, or the proposal's own content, does not satisfy the binding established at proposal creation (an incorrect token, or a proposal whose captured SQL/identifier/expiry has been altered since `proposeWrite` returned it). (구 REQ-010의 후반부 — v0.1.3 D2 분리로 신설, 주체: THE SYSTEM)

## 5. 비기능 요구사항 및 제약 (Non-Functional Requirements / Constraints)

- **보안**: 승인 토큰은 추측 불가능해야 하며(암호학적으로 안전한 난수 또는 키드 해시 기반), 평문으로 영속 저장되지 않는다. 토큰 검증 실패·만료·재사용 시도는 모두 구조화된 에러로 보고되며 처리되지 않은 예외(unhandled exception)를 던지지 않는다 (REQ-009, REQ-010, REQ-011, REQ-019, `SPEC-DB-001` REQ-007과 동일한 원칙).
- **불변성**: 쓰기 제안에 포획된 SQL 문·식별자·만료 시각은 제안 생성 이후 변경될 수 없는 것으로 취급된다 — 설령 호출자가 제안 객체를 변형하더라도, 그 변형은 토큰 검증 실패로 드러난다(REQ-010, REQ-019).
- **범위 한정**: 본 SPEC은 정확히 하나의 이미 연결된 `Connector` 인스턴스에 대한 단일 SQL 문 실행만 다룬다. 배치(batch) 다중 문장 쓰기, 복수 엔진에 걸친 동시 쓰기(cross-engine write)는 이 SPEC의 범위가 아니다(§6 참조).
- **호환성**: Node.js LTS, TypeScript (`tech.md` §1 결정 유지). 기존 `packages/core`의 `Connector`/`ConnectorError` 타입을 확장하되 재정의하지 않는다.
- **동시성 범위**: 본 SPEC의 단일 사용(single-use) 및 유효 기간 집행은 단일 프로세스 내 메모리 상태를 전제로 한다. 여러 프로세스(예: GUI와 MCP 서버가 동시에 실행되는 경우)가 같은 제안을 공유하는 시나리오에 대한 분산 집행 보장은 이 SPEC의 범위가 아니다(§6 참조, `plan.md` §5 위험 분석 참조).

## 6. 범위 제외 (Out of Scope / What NOT to Build)

다음 항목은 이 SPEC의 범위에서 명시적으로 제외한다 (out of scope).

### Out of Scope — MCP 도구 노출

- 이 코어 레이어(`proposeWrite`/`executeApprovedWrite`)를 MCP 도구(tool)로 외부에 노출하는 작업은 이 SPEC에 포함하지 않는다. `packages/mcp-server`는 이 SPEC에서 수정하지 않는다. 결정 근거는 `plan.md` §2.1(core-vs-MCP 노출 범위 결정)을 참조 — `SPEC-DB-001`(core) → `SPEC-API-002`(MCP 노출), `SPEC-DB-003`(core) → `SPEC-API-004`(MCP 노출)로 이어진 기존 레이어링 관례를 그대로 유지한다. MCP 노출은 별도의 후속 SPEC(가칭 `SPEC-API-006` 또는 그 이상 번호)의 대상이다.

### Out of Scope — GUI 승인 다이얼로그 / 사용자 승인 UX

- 사람이 제안된 SQL 변경 내용을 실제로 확인하고 승인/거부를 입력하는 화면(데스크톱 GUI 다이얼로그, CLI 프롬프트, MCP 클라이언트 측 확인 흐름 등)은 이 SPEC에 포함하지 않는다. 이 SPEC은 "승인 없이는 실행되지 않는다"는 불변식을 코어에 기계적으로 강제할 뿐이며, 그 불변식을 사람에게 보여주고 입력을 받는 실제 UX는 독립 실행 GUI(`product.md` §3.5, 아직 SPEC화되지 않음) 또는 향후 MCP 노출 SPEC의 대상이다.

### Out of Scope — 롤백/실행 취소 (rollback/undo)

- 승인된 쓰기가 실행된 이후 그것을 되돌리는 메커니즘(데이터베이스 트랜잭션 롤백을 안전장치로 사용, 백업 기반 undo, 변경 이력 기반 복구 등)은 이 SPEC에 포함하지 않는다. `interview.md` Round 8은 "자동 롤백 기능"이 명시적으로 선택되지 않은 대안이었음을 기록한다 — 이 SPEC의 유일한 안전장치는 승인-후-실행이다(REQ-017).

### Out of Scope — 승인 없는 자동 실행

- 사람의 명시적 승인 없이 DDL/DML을 실행하는 모든 경로(예: "신뢰된 호출자는 승인을 생략할 수 있는" 우회 옵션, 재시도 시 이전 승인을 자동 재사용하는 기능)는 이 SPEC에 포함하지 않으며, REQ-015/REQ-016에 의해 명시적으로 금지된다.

### Out of Scope — 배치/다중 문장 쓰기 및 cross-engine 쓰기

- 하나의 호출로 여러 SQL 문을 함께 제안·승인·실행하는 배치 쓰기, 그리고 `SPEC-DB-003`의 교차 질의 패턴을 쓰기 쪽으로 확장하는 cross-engine 쓰기(두 엔진에 걸친 분산 트랜잭션 등)는 이 SPEC의 MVP 범위가 아니다. 이 SPEC은 정확히 하나의 연결된 `Connector`에 대한 단일 문장만 다룬다.

### Out of Scope — 다중 사용자 권한 모델 / RBAC

- "누가 승인할 권한이 있는가"를 규정하는 역할 기반 접근 제어(RBAC), 다중 사용자 간 승인 권한 분리는 이 SPEC의 범위가 아니다. 이 SPEC의 승인 토큰은 "사람이 승인했다"는 사실 하나만 전달하는 단일 신뢰 경계 메커니즘이며, "어느 사람"을 구분하지 않는다.

### Out of Scope — 자연어 → 쓰기 SQL 생성

- 자연어 요청을 DDL/DML SQL 문으로 변환(NL→Write SQL)하는 로직은 이 SPEC에 포함하지 않는다. 기존 결정(`SPEC-DB-001/spec.md` §6, `product.md` §5 항목 3)과 동일한 원칙 — SQL 생성 주체(AI 클라이언트 또는 DBMind 자체 LLM 호출)는 상위 레이어의 책임이며, `proposeWrite`의 입력은 이미 만들어진 SQL 문자열이다.

## 7. 의존성 (Dependencies)

- **`SPEC-DB-001` (필수 선행, 완료됨)** — `Connector` 인터페이스, `ConnectorError`/`createConnectorError`/`isConnectorError`를 그대로 확장·재사용한다. `isReadOnlyQuery`/`assertReadOnlyQuery`는 참조만 하며 수정하지 않는다(REQ-013).
- `SPEC-API-002`, `SPEC-DB-003`, `SPEC-API-004`에 대한 기술적 의존은 없다 — 이 SPEC은 `packages/core`와 그 엔진 adapter(`packages/connector-postgresql`, `packages/connector-oracle`)만 수정하며 `packages/mcp-server`에 영향을 주지 않는다(§6 참조).
- 향후 MCP 노출 SPEC(미생성)이 이 SPEC의 `proposeWrite`/`executeApprovedWrite`에 의존하게 될 것이다 (역방향 의존, `SPEC-DB-001`→`SPEC-API-002` 및 `SPEC-DB-003`→`SPEC-API-004`와 동일한 관례).

## 8. 참고 문서 (References)

- `.moai/project/product.md` §3.4, §5 (항목 2), §6
- `.moai/project/interview.md` Round 8
- `SPEC-DB-001/spec.md` §2, §6 "Out of Scope — 쓰기 작업 및 승인/롤백 플로우", REQ-007, REQ-009
- `packages/core/src/connector/Connector.ts`, `packages/core/src/errors/ConnectorError.ts`, `packages/core/src/safety/readOnlyGuard.ts`
