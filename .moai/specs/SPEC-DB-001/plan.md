# SPEC-DB-001 구현 계획 (plan.md)

> 연관 문서: `spec.md` (요구사항), `acceptance.md` (인수 기준), `spec-compact.md` (압축 발췌)

## 1. 배경 및 목표

DBMind의 핵심 차별 가치(이종 멀티 엔진 자연어 통합 질의, `product.md` §3.1)를 지탱하는 기초 레이어를 만든다. 이 SPEC이 끝나면 GUI와 MCP 서버(SPEC-API-002)가 공유할 수 있는 안정적인 `Connector` 인터페이스와 공통 IR이 존재해야 한다.

## 2. 핵심 설계 결정 (변경 가능성 높은 순서로 정렬)

변경 가능성이 높은(되돌리기 어려운) 결정을 먼저 다루고, 기계적인 작업은 §3/§6 뒤쪽에 배치한다.

### 2.1 공통 스키마 IR(Intermediate Representation) 데이터 모델 — 변경 영향도: 높음

- 결정 필요 사항: 테이블/컬럼/타입/PK/FK/인덱스를 엔진 중립적으로 어떻게 표현할지.
- 제안 방향: 공통 타입(enum 성격의 중립 타입 분류) + 엔진별 raw native type 문자열을 함께 보존하는 이중 표현. 손실 없는 매핑을 우선한다.
- 영향 범위: 이후 모든 adapter의 `introspectSchema` 구현, MCP 서버(SPEC-API-002)의 응답 스키마, 향후 cross-engine 오케스트레이션(SPEC-DB-003)이 전부 이 모델에 의존한다. 가장 먼저 합의하고 가장 늦게 바꿔야 하는 결정이다.

### 2.2 `Connector` 공통 인터페이스 시그니처 — 변경 영향도: 높음

- `connect(config)` / `disconnect()` / `introspectSchema()` / `executeReadQuery(sql)` 네 메서드의 입력/출력 타입 계약.
- 영향 범위: SPEC-API-002(MCP 서버)가 이 인터페이스를 그대로 소비하므로, 인터페이스 변경은 다운스트림 SPEC의 재작업을 유발한다. §0 (SPEC-API-002 plan.md 선행 조건)와 직결.

### 2.3 자격증명 저장 방식 — 변경 영향도: 중간

- 옵션 A: 환경변수만 지원 — 구현 단순, 로테이션/다중 연결 관리 불편.
- 옵션 B: 로컬 암호화 저장소(OS keychain 연동 또는 암호화 파일) — 구현 복잡, UX 개선.
- MVP 결정: 두 방식을 모두 지원하되 기본값은 환경변수. `CredentialStore`라는 추상 인터페이스로 분리하여 구현체를 이후 교체 가능하게 설계한다.

## 3. 마일스톤 (Priority 기반, 시간 추정 없음)

- **M1** (Priority High): `Connector` 공통 인터페이스 + 공통 IR 타입 정의 (`packages/core`)
- **M2** (Priority High): PostgreSQL adapter — `connect`/`disconnect` (`pg` 기반)
- **M3** (Priority High): Oracle adapter — `connect`/`disconnect` (`node-oracledb` Thin mode 기반)
- **M4** (Priority High): `introspectSchema` — 두 엔진 모두 공통 IR로 매핑
- **M5** (Priority High): `executeReadQuery` — read-only 경계 검증(DDL/DML 거부) 포함
- **M6** (Priority Medium): 구조화된 연결 에러 상태 처리 (invalid credential / unreachable host)
- **M7** (Priority Medium): `CredentialStore` 추상화 및 환경변수 기반 기본 구현
- **M8** (Priority Low, Optional): 드라이버 레벨 커넥션 풀링 재사용
- **M9** (Priority Medium, 기계적 작업 — 마지막 배치): 단위/통합 테스트 작성, 커버리지 확인

## 4. 기술 스택 세부사항

- 런타임: Node.js LTS (정확한 최소 버전은 구현 착수 시 확정, `tech.md` §5)
- 언어: TypeScript
- PostgreSQL 드라이버: `node-postgres` (`pg`) — `tech.md` §1/§2에서 생태계 성숙도 근거로 명시
- Oracle 드라이버: `node-oracledb`, **Thin mode 우선** (Oracle Instant Client 의존성 회피)
- 로컬 테스트 환경: PostgreSQL(Docker 컨테이너), Oracle(XE Docker 이미지 또는 샌드박스 인스턴스)

## 5. 위험 분석 및 완화책 (Risk Analysis & Mitigation)

| 위험 | 영향 | 완화책 |
|---|---|---|
| `node-oracledb` Thin mode가 일부 Oracle 데이터타입/기능을 미지원 | 스키마 introspection 결과 누락 가능 | 미지원 타입 목록 사전 조사, 발견 시 전체 introspection을 실패시키지 않고 구조화된 warning으로 처리 |
| Oracle 테스트 환경 확보 난이도(라이선스/설치 복잡도) | 테스트 커버리지 저하, CI 불안정 | Oracle XE Docker 이미지로 로컬/CI 통합 테스트 환경 통일 |
| 공통 IR 모델이 두 엔진의 타입 차이를 과도하게 단순화 | 향후 cross-engine 질의(SPEC-DB-003)에서 타입 불일치 버그 | raw native type 문자열을 IR에 함께 보존해 정보 손실 방지 (§2.1) |
| 자격증명 저장소 설계가 너무 일찍 고정되어 향후 OS keychain 연동이 어려워짐 | 보안 요구 변경 시 재작업 비용 | `CredentialStore` 인터페이스로 추상화, 구현체 교체 가능하게 설계 (§2.3) |
| `executeReadQuery`의 read-only 경계 검증이 SQL 파싱 오류로 우회될 가능성 | 쓰기 작업이 실수로 실행됨 — `product.md` §3.4 핵심 안전 원칙 위반 | 화이트리스트 기반 검증(SELECT로 시작하는 문장만 허용) + 엔진 드라이버 레벨 read-only 세션/트랜잭션 옵션 병행 검토 |

## 6. 작업 분해 구조 (Task Decomposition) — 기계적 배치 목록

- `packages/core/src/connector/Connector.ts` — 공통 인터페이스 (§2.2)
- `packages/core/src/schema/` — IR 타입 정의 (§2.1)
- `packages/core/src/credentials/` — `CredentialStore` 추상화 + 환경변수 기본 구현 (§2.3)
- `packages/core/src/safety/` — read-only 경계 검증 (쓰기 승인 로직 자체는 제외, §6 Out of Scope in spec.md)
- `packages/connector-postgresql/src/` — PostgreSQL adapter
- `packages/connector-oracle/src/` — Oracle adapter

## 7. 참고 / 연관 SPEC

- `SPEC-API-002` (역방향 의존): 이 SPEC의 `Connector` 인터페이스를 그대로 소비한다. 인터페이스 변경 시 SPEC-API-002에 영향.
- `SPEC-DB-003` (미생성, 로드맵): cross-engine 질의 오케스트레이션 — 이 SPEC의 IR 설계가 선행 조건.
