---
id: SPEC-DB-001
title: "이종 엔진 커넥터 및 공통 스키마 추상화 코어 (Oracle + PostgreSQL)"
version: "0.1.0"
status: in-progress
created: 2026-12-07
updated: 2026-12-08
author: ircp
priority: P0
phase: "v0.1.0"
module: "packages/core"
lifecycle: spec-anchored
tags: "database, connector, schema, oracle, postgresql, core"
issue_number: 0
tier: M
---

## HISTORY

### v0.1.0 (2026-12-07)

- 최초 작성 (draft). `interview.md` Round 1/4/6/7 및 `product.md` §3.1-§3.2, `structure.md` §1-§2, `tech.md` §1-§3 결정 사항을 기반으로 SPEC 초안 작성.
- 작성자: ircp
- 상태: draft — 아직 코드 구현 없음 (신규 프로젝트, Phase 0.3/0.5 단계)
- plan-audit 리뷰(review-1) 반영 수정: REQ-010 SHOULD→SHALL 교정(D1), REQ-001 인수 기준 신설(D2), AC-003 주관적 표현("합리적인") 제거(D3), frontmatter `tier: M` 명시(D4), §5 NFR 오타 "읍" 제거(D5).

---

## 1. 개요 (Overview)

DBMind의 핵심 가치는 **이종(heterogeneous) 멀티 엔진 자연어 통합 질의**다(`product.md` §3.1, 결정됨). 이 가치를 실현하려면 MVP 단계부터 "엔진별 커넥터 + 공통 스키마 추상화 계층" 구조가 전제되어야 한다(`structure.md` §1). 본 SPEC은 이 추상화의 **코어 레이어**를 정의한다: 모든 엔진 커넥터가 구현해야 하는 공통 `Connector` 인터페이스, 엔진 중립적인 스키마 중간 표현(IR), 그리고 MVP 대상 엔진인 Oracle과 PostgreSQL에 대한 실제 adapter 구현이다.

이 코어 레이어는 GUI와 MCP 서버(SPEC-API-002) 두 진입점(entry point)이 공유하는 단일 기반이 되어야 한다(`structure.md` §1, 결정됨) — 즉 이 SPEC은 향후 모든 DB 연동 작업의 기초(foundation)이며, 독립적으로 완결된 단위다.

## 2. 용어 정의 (Glossary)

| 용어 | 정의 |
|---|---|
| Connector | 하나의 DB 엔진에 대한 연결/조회/실행 기능을 제공하는 공통 인터페이스의 구현체 (예: Oracle adapter, PostgreSQL adapter) |
| Adapter | 특정 엔진(Oracle, PostgreSQL 등)에 대한 Connector 인터페이스의 구체 구현 |
| IR (Intermediate Representation) | 엔진 중립적인 스키마 중간 표현. 테이블/컬럼/타입/PK/FK/인덱스를 엔진에 상관없이 동일한 구조로 표현 |
| Thin mode | `node-oracledb`가 Oracle Instant Client 없이 순수 JavaScript로 동작하는 모드 (Thick mode는 Instant Client 설치 필요) |
| DDL/DML | Data Definition Language(CREATE/ALTER/DROP) / Data Manipulation Language(INSERT/UPDATE/DELETE) — 본 SPEC에서는 모두 "쓰기 작업"으로 취급 |
| Read-only 경계 | `executeReadQuery`가 SELECT류 조회만 허용하고 DDL/DML을 거부하는 커넥터 레이어의 안전장치 |

## 3. 범위 (In Scope) 요약

- 공통 `Connector` 인터페이스: `connect` / `disconnect` / `introspectSchema` / `executeReadQuery`
- Oracle adapter (`node-oracledb`, Thin mode 우선 — Instant Client 의존성 회피)
- PostgreSQL adapter (`pg`)
- 엔진 중립적 스키마 IR (테이블/컬럼/타입/PK/FK/인덱스)
- 연결 설정(config) 저장 — 환경변수 또는 로컬 암호화 저장소 (평문 금지)

## 4. EARS 요구사항 (Requirements)

### 4.1 Ubiquitous Requirements (상시 요구사항)

- **REQ-001**: THE SYSTEM SHALL provide a single `Connector` interface (`connect`, `disconnect`, `introspectSchema`, `executeReadQuery`) that every engine adapter implements, with engine-neutral return types.
- **REQ-002**: THE SYSTEM SHALL represent every introspected schema in one engine-neutral intermediate representation (IR) covering tables, columns, types, primary keys, foreign keys, and indexes.

### 4.2 Event-driven Requirements (이벤트 기반 요구사항)

- **REQ-003**: WHEN valid Oracle connection parameters are supplied, THE SYSTEM SHALL connect via the Oracle adapter and confirm connectivity within a bounded timeout.
- **REQ-004**: WHEN valid PostgreSQL connection parameters are supplied, THE SYSTEM SHALL connect via the PostgreSQL adapter and confirm connectivity within a bounded timeout.
- **REQ-005**: WHEN `introspectSchema` is invoked, THE SYSTEM SHALL return the full table/column/key/index inventory mapped into the common IR within a bounded time for a representative schema size.
- **REQ-006**: WHEN `executeReadQuery` is invoked with a native engine-specific SQL statement, THE SYSTEM SHALL route it to the correct adapter and return normalized row/column results.

### 4.3 State-driven Requirements (상태 기반 요구사항)

- **REQ-007**: WHILE credentials are invalid or the host is unreachable, THE SYSTEM SHALL report a structured connection-error state rather than an unhandled exception.

### 4.4 Unwanted Requirements (금지 요구사항)

- **REQ-008**: THE SYSTEM SHALL NOT persist credentials in plaintext in any version-controlled file.
- **REQ-009**: THE SYSTEM SHALL NOT execute DDL/DML through `executeReadQuery` (read-only boundary enforced at the connector layer).

### 4.5 Optional Requirements (선택 요구사항)

- **REQ-010**: WHERE driver-level connection pooling is available, THE SYSTEM SHALL reuse pooled connections across repeated calls. (이 요구사항은 §4.5 "선택 요구사항" 분류 및 AC-009의 주석("미충족 시 블로커 아님")을 통해 비차단(non-blocking) 성격을 유지한다 — EARS/GEARS에는 SHOULD 서법이 없으므로 조동사는 항상 SHALL을 사용하고, 선택적/비차단 신호는 섹션 분류와 AC 주석으로 전달한다.)

## 5. 비기능 요구사항 및 제약 (Non-Functional Requirements / Constraints)

- **성능**: 연결 확인 및 스키마 introspection은 "bounded timeout" / "bounded time" 내에 완료되어야 한다. 구체적인 수치(ms 단위)는 구현 단계에서 설정 가능한 값으로 확정한다 (SPEC은 상한의 존재만 요구).
- **보안**: 자격증명은 환경변수 또는 로컬 암호화 저장소로만 관리한다(REQ-008). OWASP 입력 검증 원칙을 준수한다.
- **호환성**: Node.js LTS, TypeScript (`tech.md` §1 결정).
- **read-only 경계**: `executeReadQuery`는 조회 전용이며, 쓰기 작업 승인/롤백은 이 SPEC의 범위가 아니다(REQ-009, §6 참조).

## 6. 범위 제외 (Out of Scope / What NOT to Build)

다음 항목은 이 SPEC의 범위에서 명시적으로 제외한다 (out of scope).

### Out of Scope — 쓰기 작업 및 승인/롤백 플로우

- DDL/DML 쓰기 실행, 쓰기 전 사람 승인 UI/흐름, 롤백 메커니즘(트랜잭션 vs 백업 기반)은 이 SPEC에 포함하지 않는다.
- 향후 별도의 "쓰기 안전장치 SPEC"에서 다룬다 (`product.md` §3.4, §6 참조).

### Out of Scope — 이종 엔진 교차 질의(cross-engine) 분해/조인

- 하나의 질의를 여러 엔진에 걸친 하위 질의로 분해하고 결과를 애플리케이션 레벨에서 병합(조인에 준하는 연산)하는 오케스트레이션 로직은 포함하지 않는다.
- 이 기능은 `SPEC-DB-003`(아직 생성되지 않음)으로 다룰 예정이다.

### Out of Scope — 자연어 질의 처리

- 자연어를 SQL로 변환(NL→Query)하는 로직은 이 SPEC에 포함하지 않는다. 이 SPEC의 `executeReadQuery`는 네이티브 SQL 문자열만 입력으로 받는다.

### Out of Scope — MCP 서버 노출

- 이 코어 레이어를 MCP 도구(tool)로 외부에 노출하는 작업은 `SPEC-API-002`에서 다룬다.

### Out of Scope — 독립 실행 GUI

- 데스크톱/웹 여부가 미확정인 GUI(`structure.md` §4 확인 필요 항목)는 이 SPEC의 범위가 아니며 별도 SPEC 대상이다.

### Out of Scope — 추가 엔진 지원

- MySQL(`mysql2`), SQLite(`better-sqlite3`), MongoDB(`mongodb`) 등 로드맵상의 추가 엔진 커넥터는 이 SPEC의 MVP 범위가 아니다(`tech.md` §2).

## 7. 의존성 (Dependencies)

- 없음 — 이 SPEC은 foundation SPEC이며 다른 SPEC에 의존하지 않는다.
- `SPEC-API-002`가 이 SPEC의 `Connector` 인터페이스에 의존한다 (역방향 의존).

## 8. 참고 문서 (References)

- `.moai/project/product.md` §3.1, §3.2, §3.4, §5
- `.moai/project/structure.md` §1, §2, §4
- `.moai/project/tech.md` §1, §2, §3, §5
