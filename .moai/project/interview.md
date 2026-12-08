# Project Interview

## Round 1: Vision

Question: 이 프로젝트는 무엇을 하는 프로젝트인가요?

Answer: DBNavi는 오픈소스 AI 기반 데이터베이스 관리 도구다. 참고 사례는 github.com/chrisryugj/kordoc —
한국 공문서를 AI가 읽고 쓸 수 있도록 Markdown ↔ HWPX로 변환하고, MCP(Model Context Protocol)를 통해
23개 도구를 Claude Desktop / Cursor / VS Code에 노출하는 구조다. DBNavi는 동일한 패턴을 문서가 아닌
데이터베이스에 적용한다: AI가 DB 스키마를 이해하고, 쿼리를 실행하고, 안전장치 하에 데이터를 수정할 수
있게 한다. 사용성 모델은 DBeaver(범용 DB 관리 GUI 툴)에 AI 기능을 결합한 형태를 지향한다.

## Round 2: Naming

Question: 프로젝트 이름을 확정해 주세요.

Answer: DBNavi (유지). "DB Navigator"라는 의미가 명확하고, 이미 저장소/폴더 이름으로 쓰이고 있어
변경하지 않기로 함. 다른 DB 관리 툴(DBeaver 등)과 이름 충돌/상표 문제 없음.

## Round 3: Initial Engine Scope (REVISED — see Round 6)

Question: 어떤 DB 엔진까지 지원하며 시작할까요?

Answer (수정 이전): PostgreSQL부터 시작 (MVP) — 최초 답변. 이후 Round 6에서 "멀티DB"의 실제 의미가
확인되면서 범위가 바뀜. 최종 결정은 Round 6 참고.

## Round 4: Technology Stack

Question: 주 개발 언어/런타임은 무엇인가요?

Answer: TypeScript / Node.js. 참고 프로젝트 kordoc과 동일한 스택이며, Anthropic의 MCP(Model Context
Protocol) SDK가 TypeScript에서 가장 성숙하고, PostgreSQL 드라이버(예: node-postgres/pg) 생태계도
풍부함.

## Round 5: Application Form

Question: DBNavi는 어떤 형태의 애플리케이션인가요?

Answer: 자체 GUI + MCP 서버 둘 다 제공한다 (범용 접근, 구현 범위가 가장 큼을 인지하고 선택). DBeaver와
같이 독립 실행 가능한 화면(데스크톱 또는 웹)을 제공하면서, 동시에 MCP 서버로 동작하여 Claude Desktop
등 외부 AI 클라이언트에서도 연결해 사용할 수 있어야 한다.

## Round 6: Multi-DB Meaning (FINAL — supersedes Round 3's original answer)

Question: "멀티DB 연결 + 자연어 검색" 요구사항이 정확히 어떤 범위인가요?

Answer (1차, 오해): 엔진은 PostgreSQL로 유지한 채 같은 엔진의 여러 연결(개발/운영 등)만 동시에
등록하는 것이라고 orchestrator가 잘못 이해함.

Answer (최종, 사용자 직접 정정): "멀티DB"는 **서로 다른 종류의 DB 엔진을 동시에 연결**해서 자연어로
가로질러 질의하는 기능이다. 예시로 Oracle+MySQL, 또는 Oracle+MongoDB처럼 관계형과 관계형, 또는
관계형과 문서형(NoSQL) DB를 함께 연결한 상태에서 하나의 자연어 질의로 원하는 데이터를 찾아야 한다.
단순히 같은 엔진의 여러 인스턴스를 붙이는 것이 아니라, **이종(heterogeneous) DB 통합 질의**가
핵심 가치임.

## Round 7: MVP Engine Combination (final, replaces Round 3)

Question: 이종 멀티 엔진 자연어 질의 MVP는 어떤 엔진 조합부터 시작할까요?

Answer: Oracle + PostgreSQL (권장, 선택됨). 둘 다 관계형 DB라서 스키마 모델이 비슷해 구현 난이도가
비교적 수월함 — 관계형 두 엔진 간 자연어 질의부터 검증하고, 이후 MongoDB 같은 문서형 DB로 확장하는
단계적 전략. MySQL, SQLite 등은 이후 확장 대상.

이에 따라 아키텍처는 처음부터 "엔진별 커넥터 + 공통 스키마/질의 추상화 계층"을 전제로 설계해야 함 —
PostgreSQL 단일 엔진을 가정한 설계는 적합하지 않음.

## Round 8: Open Assumptions — Final Confirmation

Question: product.md에 "확인 필요"로 표시된 3개 항목(라이선스, 쓰기 안전장치 정책, GUI 모드의
자연어→쿼리 번역 주체)을 확정해 주세요.

Answer:

1. **라이선스**: MIT (확정). kordoc과 동일.
2. **쓰기(write) 안전장치**: 모든 쓰기 작업(DDL/DML)은 실행 전 사람 승인 필수 (확정, 선택됨).
   자동 롤백 기능이나 "쓰기 기능을 다음 단계로 미루는" 대안은 선택되지 않음 — 가장 안전한 옵션을
   그대로 선택함.
3. **GUI 모드의 자연어→쿼리 번역 주체**: DBNavi 자체가 LLM을 호출해야 하며, 사용자가 자신의 AI API
   키(Claude/OpenAI 등)를 입력해 쓰는 방식에 더해 **로컬/오프라인 모델도 선택 가능하게 지원**한다
   (확정). 즉 "API 키 방식" + "로컬 모델 방식" 둘 다 지원.

이 세 항목은 더 이상 "확인 필요"가 아니라 "결정됨"으로 문서를 갱신해야 함.

## Round 9: Product Rename — DBNavi → DBMind

Question: 제품 이름을 바꾸고 싶다 (DBNavi → ?). 후보를 같이 생각해보자.

Answer: **DBMind**로 최종 결정. Round 2의 "DBNavi 유지" 답변은 이 결정으로 **대체(superseded)**됨 —
그 시점에는 폴더/저장소 이름과 다르게 가는 것이 부담스러워 유지로 결정했으나, 이후 사용자가 직접
이름 변경을 요청하며 재검토함. 후보로 OmniQuery/QueryNexus/Crossbase/DBMind를 제시했고, "AI가 DB를
이해한다"는 뜻을 담은 DBMind를 선택함.

**변경 범위**: 문서(product.md/structure.md/tech.md)와 SPEC(SPEC-DB-001, SPEC-API-002) 안의 모든
제품명을 DBMind로 교체함. **프로젝트 폴더/저장소 이름(`/home/sklee/moai/DBNavi`) 변경은 세션 밖에서
사용자가 직접 수행해야 함** — 현재 세션이 바로 그 폴더 안에서 동작 중이라, 세션 내부에서 폴더 자체를
안전하게 바꿀 수 없음 (절대경로 참조가 깨질 위험). SPEC ID(SPEC-DB-001, SPEC-API-002)는 도메인
기반 식별자라 제품명과 무관하므로 변경하지 않음.
