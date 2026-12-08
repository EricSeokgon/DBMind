# DBMind — 구조 (사전 설계안 / Target Architecture)

> ⚠️ **이 문서는 목표 아키텍처(사전 설계안)이며, 실제 구현된 코드베이스를 반영하지 않는다.** 2025년 기준 이 프로젝트는 신규(empty) 프로젝트로, git 저장소도 `package.json`도 아직 생성되지 않았다. 아래 구조는 `interview.md`의 결정 사항에서 도출된 설계 의도이며, 실제 SPEC/구현 단계에서 세부 사항이 바뀔 수 있다.

## 1. 아키텍처 설계 원칙

핵심 전제: DBMind의 핵심 가치는 **이종(heterogeneous) 멀티 엔진 자연어 통합 질의**다 (interview.md Round 6/7, **결정됨**). 이에 따라 아키텍처는 **MVP 단계부터** "엔진별 커넥터 + 공통 스키마/질의 추상화 계층" 구조를 전제로 설계해야 한다.

- **PostgreSQL 단일 엔진을 가정한 설계는 적합하지 않다** — MVP가 Oracle+PostgreSQL 두 엔진뿐이어도, 추상화 계층 없이 특정 엔진에 결합된 설계는 이후 MySQL/SQLite/MongoDB 확장을 가로막는다.
- 엔진 커넥터는 "플러그인"처럼 추가 가능해야 한다 — 관계형(Oracle, PostgreSQL, MySQL, SQLite)과 문서형/NoSQL(MongoDB 등)을 동일한 상위 인터페이스로 수용할 수 있는 구조.
- 애플리케이션 형태가 GUI + MCP 서버 둘 다이므로 (interview.md Round 5, **결정됨**), 엔진 추상화/질의 로직은 두 진입점(entry point)이 공유하는 코어 계층에 위치해야 한다 — GUI와 MCP 서버가 각자 로직을 중복 구현하지 않는다.

**결정됨** (interview.md Round 5, 6, 7에서 직접 도출)

## 2. 디렉터리 구조 (목표)

```
DBMind/
├── packages/                      # 모노레포 구조 가정 (확인 필요 — 아래 §3 참조)
│   ├── core/                      # 엔진-추상화 계층 (코어)
│   │   ├── src/
│   │   │   ├── connector/         # 커넥터 공통 인터페이스 정의
│   │   │   │   └── Connector.ts   # 모든 엔진 커넥터가 구현하는 인터페이스
│   │   │   ├── schema/            # 공통 스키마 추상 모델 (테이블/컬럼/관계 등을
│   │   │   │                      # 엔진 중립적으로 표현)
│   │   │   ├── query/             # 공통 질의 추상화 계층 — 자연어 질의 결과를
│   │   │   │                      # 엔진별 실제 쿼리로 라우팅/집계
│   │   │   ├── cross-engine/      # 이종 엔진 간 통합 질의 오케스트레이션
│   │   │   │                      # (여러 커넥터에 걸친 질의 분해·집계)
│   │   │   └── safety/            # 쓰기(write) 안전장치 — 승인/롤백 정책 적용 지점
│   │   │                          # (구체 정책은 확인 필요, §4 참조)
│   │   └── package.json
│   │
│   ├── connector-oracle/          # Oracle 커넥터 (MVP)
│   │   └── src/
│   ├── connector-postgresql/      # PostgreSQL 커넥터 (MVP)
│   │   └── src/
│   │   # 이후 확장: connector-mysql/, connector-sqlite/, connector-mongodb/ 등
│   │
│   ├── mcp-server/                # MCP 서버 모듈 — AI 클라이언트에 도구 노출
│   │   └── src/
│   │       ├── tools/             # 노출할 MCP 도구 정의 (스키마 조회, 질의 실행,
│   │       │                      # 쓰기 실행 등)
│   │       └── server.ts          # MCP 서버 엔트리포인트
│   │
│   └── gui/                       # 독립 실행 GUI (데스크톱 또는 웹 — 확인 필요, §3)
│       └── src/
│
├── .moai/                         # MoAI-ADK 프로젝트 관리 디렉터리 (기존 생성됨)
│   ├── project/                   # product.md, structure.md, tech.md (본 문서 포함)
│   └── specs/                     # SPEC 문서 (아직 미생성 — 추후 /moai plan으로 생성)
│
├── .claude/                       # MoAI-ADK / Claude Code 설정
├── package.json                   # 루트 (모노레포 워크스페이스 설정 — 가정)
└── README.md
```

## 3. 모듈 구성 (개념적 레이어)

| 레이어 | 역할 | 상태 |
|---|---|---|
| **core (엔진 추상화)** | 커넥터 공통 인터페이스, 공통 스키마 모델, 질의 추상화, 이종 엔진 통합 질의 오케스트레이션, 쓰기 안전장치 적용 지점 | 결정됨 — 반드시 존재해야 하는 레이어 (interview.md Round 7) |
| **connector-oracle** | Oracle 전용 연결/쿼리 실행/스키마 조회 어댑터 | 결정됨 — MVP 포함 엔진 (interview.md Round 7) |
| **connector-postgresql** | PostgreSQL 전용 연결/쿼리 실행/스키마 조회 어댑터 | 결정됨 — MVP 포함 엔진 (interview.md Round 7) |
| **connector-\* (확장)** | MySQL, SQLite (관계형), MongoDB (문서형) 등 추가 엔진 | 결정됨 — 로드맵상 확장 대상이나 MVP 범위 아님 (interview.md Round 7) |
| **mcp-server** | MCP 프로토콜로 core 계층의 기능(스키마 조회, 질의 실행, 쓰기 실행 등)을 도구(tool)로 노출 — Claude Desktop 등 외부 AI 클라이언트가 연결 | 결정됨 (interview.md Round 5) |
| **gui** | DBeaver 유사 독립 실행 화면. core 계층을 내부적으로 사용 | 결정됨 (기능 존재) / **확인 필요** (데스크톱 vs 웹, §4 참조) |

## 4. 확인 필요 (구조 관련 미확정 사항)

아래 사항들은 interview.md에 명시적으로 확정되지 않았으며, 이 문서의 구조는 잠정 가정이다. 실제 설계/SPEC 단계에서 확정이 필요하다.

1. **모노레포 vs 단일 패키지 구조 — 확인 필요**: 위 구조는 `packages/*` 모노레포 워크스페이스 형태를 가정했으나, interview.md에 명시적 결정은 없다. 패키지 수가 적은 초기 MVP는 단일 패키지로 시작하고 추후 분리하는 방식도 가능하다.
2. **GUI의 데스크톱/웹 구현 방식 — 확인 필요**: interview.md Round 5는 "데스크톱 또는 웹"이라는 선택지를 모두 언급했으나 최종 택일은 없다. (참고: Electron 기반 데스크톱 앱이라면 Main/Renderer 프로세스 분리 구조가 추가로 필요하다.)
3. **쓰기 안전장치의 구체적 구현 위치/흐름 — 확인 필요**: `core/safety/`를 개념적 적용 지점으로 표시했으나, 승인 UI/CLI 흐름, 롤백 메커니즘(트랜잭션 vs 백업 기반 등)은 미정이다 (interview.md Open Assumptions).
4. **자연어 → 쿼리 번역 로직의 위치 — 확인 필요**: MCP 모드에서는 외부 AI 클라이언트가 이 역할을 수행한다고 가정하지만, GUI 모드에서 동일 기능을 제공하려면 `core` 또는 `gui` 어딘가에 LLM 호출 로직이 필요할 수 있다 — 위치 미정 (interview.md Open Assumptions).
