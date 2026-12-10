# SPEC-DB-005 코드베이스 리서치 (research.md)

> 연관 문서: `spec.md` (요구사항 REQ-001~REQ-020), `plan.md` (구현 계획), `design.md` (아키텍처 설계)
>
> 본 문서는 Tier L 격상(v0.1.2)에 따라 신설되었다. `design.md`가 내린 네 가지 설계 결정이 왜 기존 코드베이스 관례와 일치하는지를, 실제로 읽은 소스 파일을 근거로 기록한다. 아래 모든 인용은 2026-12-10 시점의 `packages/core`·`packages/connector-oracle` 소스를 직접 읽고 확인한 사실이며, 추론이 아니다.
>
> v0.1.3: spec.md REQ-007/REQ-010 분리(D1/D2)에 따라 아래 REQ 인용을 갱신했다.

## 1. 조사 대상과 목적

| 파일 | 조사 목적 |
|---|---|
| `packages/core/src/connector/Connector.ts` | `Connector` 인터페이스의 기존 계약 형태 — `executeApprovedWrite`를 어떻게 확장해야 기존 패턴과 일치하는지 확인 |
| `packages/core/src/safety/readOnlyGuard.ts` | 기존 안전 게이트(`isReadOnlyQuery`)의 구조 — `writeStatementGuard.ts`가 "형제 파일"로서 따라야 할 패턴 확인 |
| `packages/connector-oracle/src/OracleConnector.ts` | Oracle adapter의 `autoCommit` 처리 현황 — D4(§design.md) 위험이 실제로 존재하는지 확인 |
| `packages/core/src/errors/ConnectorError.ts` | 구조화된 에러 패턴 — 신규 에러 사유(`not_a_write_statement` 등)를 추가하는 방식 확인 |

## 2. `Connector.ts` — 기존 인터페이스 계약 형태

### 2.1 확인한 사실

```ts
export interface Connector {
  connect(config: ConnectionConfig): Promise<ConnectOutcome>;
  disconnect(): Promise<void>;
  introspectSchema(): Promise<IntrospectSchemaOutcome>;
  executeReadQuery(sql: string): Promise<ExecuteReadQueryOutcome>;
}
```

- `Connector`는 정확히 4개의 메서드를 가진 엔진 중립 인터페이스다. 각 메서드는 `...Outcome` 형태의 유니언 타입(성공 타입 | `ConnectorError`)을 반환하며, 예외를 던지지 않는 것이 원칙이다(`ExecuteReadQueryOutcome = QueryResult | ConnectorError`).
- 이 인터페이스는 `@MX:ANCHOR` 태그가 붙어 있다 — 주석에 "fan_in >= 3 예상 — PostgresConnector, OracleConnector, 그리고 SPEC-API-002(MCP 서버)가 이 인터페이스를 직접 소비한다. 시그니처 변경은 모든 adapter와 다운스트림 SPEC의 재작업을 유발한다"라고 명시되어 있다.
- 성공/실패를 판별하는 타입 가드 패턴이 이미 확립되어 있다(`isConnectionSuccess`).

### 2.2 설계 결정에 대한 함의

- `design.md` D1이 `executeApprovedWrite`를 `Connector` 인터페이스의 **새 메서드**로 추가하기로 한 결정은, 기존 4-메서드 계약의 확장(추가)이지 재정의가 아니다 — `@MX:ANCHOR` 경고가 명시하듯 기존 시그니처(connect/disconnect/introspectSchema/executeReadQuery)는 전혀 변경하지 않는다.
- `executeApprovedWrite`의 반환 타입도 기존 패턴(`...Outcome` 유니언, 예외 미사용)을 그대로 따라야 한다 — `spec.md`가 요구하는 `ExecuteWriteOutcome` 역시 `WriteExecutionResult | ConnectorError` 형태로 설계하는 것이 기존 관례와 일치한다.
- "fan_in >= 3" 경고는 이 SPEC에도 적용된다 — `Connector` 인터페이스에 메서드를 추가하면 PostgresConnector·OracleConnector 양쪽 adapter의 재작업이 필요하다는 점이 `plan.md` M5/M6에 이미 반영되어 있다.

## 3. `readOnlyGuard.ts` — 기존 안전 게이트의 구조

### 3.1 확인한 사실

`readOnlyGuard.ts`(55줄)는 다음 4단계 구조를 갖는다:

1. **주석 스트리핑**(`stripSqlComments`) — 블록 주석(`/* ... */`)과 라인 주석(`-- ...`)을 제거해, 금지 키워드가 주석 안에 숨겨져 검사를 통과하는 것을 방지.
2. **단일 문장 검증** — `cleaned.split(";")`로 세미콜론 분리 후, 비공백 segment가 정확히 1개인지 확인(`segments.length !== 1` → 거부). 이것이 "스택된(stacked) 다중 문장" 거부 메커니즘이다.
3. **허용 키워드 접두사 검사** — `/^(SELECT|WITH)\b/i`로 문장이 SELECT 또는 WITH로 시작하는지 확인. WITH인 경우 본문에 SELECT가 포함되어야 함을 추가로 요구.
4. **금지 키워드 전체 검사** — `FORBIDDEN_KEYWORDS` 정규식(`INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|MERGE|REPLACE|EXEC|EXECUTE|CALL|LOCK|VACUUM|COPY`)으로 전체 문장을 스캔해 DDL/DML 키워드가 어디에도 없는지 재확인(화이트리스트에 더한 2차 방어선).

`assertReadOnlyQuery`는 `isReadOnlyQuery`가 false면 `ReadOnlyViolationError`(이름 있는 `Error` 서브클래스)를 던진다 — adapter(`executeReadQuery`)가 이를 try/catch로 받아 `ConnectorError`로 변환한다(§5 참조).

### 3.2 설계 결정에 대한 함의

- `design.md` §2.3이 `writeStatementGuard.ts`를 "`readOnlyGuard.ts`의 구조를 그대로 따르되, 허용 기준이 반전된다"고 설계한 근거가 바로 이 4단계 구조다. `plan.md` §5 위험 분석의 "스택된 다중 문장을 단일 문장으로 오판" 위험에 대한 완화책도, `readOnlyGuard.ts`가 이미 세미콜론 분리로 이 문제를 해결하고 있다는 사실에서 직접 도출되었다.
- **반전되는 부분**: `isWriteStatement`는 1단계(주석 스트리핑)·2단계(단일 문장 검증)를 그대로 재사용하는 개념으로 유지하되, 3단계(허용 접두사)는 SELECT/WITH가 아니라 단일 DDL/DML 키워드(INSERT/UPDATE/DELETE/CREATE/ALTER/DROP 등)로 시작해야 하고, 4단계(금지 검사)는 반대로 SELECT 전용 조회가 아님을 확인하는 방향으로 바뀐다.
- **반전되지 않는 부분 — 중요한 재확인**: `readOnlyGuard.ts` 파일 자체는 한 줄도 수정하지 않는다(REQ-013). `writeStatementGuard.ts`는 **독립적으로 재구현**된 새 파일이며, `readOnlyGuard.ts`의 함수를 import해 재사용하는 것이 아니다 — 두 경계가 "재사용"이 아니라 "병존"이어야 한다는 spec.md의 요구(§2 용어 정의 "Read-only 경계")와 일치한다.

## 4. `OracleConnector.ts` — `autoCommit` 처리 현황 확인

### 4.1 확인한 사실

```ts
async executeReadQuery(sql: string): Promise<ExecuteReadQueryOutcome> {
  if (!this.connection) {
    return createConnectorError("not_connected", "executeReadQuery() called before connect()");
  }
  try {
    assertReadOnlyQuery(sql);
  } catch (err) {
    if (err instanceof ReadOnlyViolationError) {
      return createConnectorError("read_only_violation", err.message);
    }
    throw err;
  }
  try {
    const result = await this.connection.execute(sql);
    const columns = (result.metaData ?? []).map((m) => m.name);
    const rows = (result.rows ?? []) as unknown[][];
    return { columns, rows };
  } catch (err) {
    return mapOracleError(err);
  }
}
```

`connection.execute(sql, ...rest: unknown[])`로 선언된 로컬 `OracleDbConnection` 인터페이스 전체를 grep한 결과, `executeReadQuery`를 포함해 `introspectSchema`의 스키마 조회 4건까지 **`connection.execute()` 호출 어디에서도 두 번째 인자(bind) 또는 세 번째 인자(execute options, 여기에 `autoCommit`이 들어감)가 전달되지 않는다**. 즉 현재 코드베이스에는 `autoCommit: true`를 명시적으로 전달하는 코드 경로가 **단 한 곳도 없다** — 지금까지는 모든 `execute()` 호출이 읽기 전용(조회)이었기 때문에 커밋 여부가 결과에 영향을 주지 않아 이 문제가 드러나지 않았을 뿐이다.

### 4.2 설계 결정에 대한 함의

- 이 사실은 `design.md` D4("Oracle `autoCommit` 기본값 처리")가 식별한 위험이 **추상적 우려가 아니라, 기존 코드가 실제로 이 패턴(옵션 없는 `execute()`)을 쓰고 있다는 사실에 근거한 구체적 위험**임을 확인한다. `executeApprovedWrite`를 구현할 때 기존 `executeReadQuery`의 `connection.execute(sql)` 호출을 그대로 복사하면(가장 자연스러운 "기존 패턴 재사용" 충동), 위험이 그대로 재현된다.
- 따라서 `executeApprovedWrite`는 **의도적으로 기존 패턴에서 벗어나** `connection.execute(proposal.sql, [], { autoCommit: true })` 형태로 호출해야 한다 — 이것은 "기존 코드 스타일을 따르라"는 일반 원칙에 대한 의도적이고 문서화된 예외이며, 그 이유가 바로 이 리서치에서 확인한 사실(기존에는 옵션이 전달된 적이 없다)이다.
- `not_connected` 에러 처리 패턴(`!this.connection` 검사 → `createConnectorError("not_connected", ...)`)은 REQ-012가 요구하는 것과 정확히 동일한 형태다 — `executeApprovedWrite`도 이 선두 검사를 동일하게 구현해야 한다(기존 패턴 재사용이 맞는 지점).

## 5. `ConnectorError.ts` — 구조화된 에러 패턴

### 5.1 확인한 사실

```ts
export type ConnectorErrorReason =
  | "auth_failed"
  | "unreachable"
  | "timeout"
  | "read_only_violation"
  | "not_connected"
  | "unknown";

export interface ConnectorError {
  status: "error";
  reason: ConnectorErrorReason;
  message: string;
}

export function createConnectorError(reason: ConnectorErrorReason, message: string): ConnectorError { ... }
export function isConnectorError(value: unknown): value is ConnectorError { ... }
```

- `ConnectorErrorReason`은 **판별 유니언(discriminated union) 리터럴 문자열 타입**이다 — 새 에러 사유를 추가하려면 이 유니언에 리터럴을 추가하기만 하면 되고, 별도의 에러 클래스 계층을 만들 필요가 없다.
- `isConnectorError`는 런타임 타입 가드이며, `status`/`reason`/`message` 필드의 존재와 타입만 검사한다 — 구조적 타이핑(structural typing)이다.
- 모든 adapter 실패 경로(인증 실패, 도달 불가, 타임아웃, read-only 위반, 미연결)가 예외가 아니라 이 구조화된 객체로 통일되어 있다.

### 5.2 설계 결정에 대한 함의

- REQ-007/REQ-018(`not_a_write_statement`), REQ-009(`proposal_expired`), REQ-010/REQ-019(`approval_token_mismatch`), REQ-011(`proposal_already_consumed`) 4개의 신규 에러 사유는 `ConnectorErrorReason` 유니언에 리터럴을 추가하는 것으로 충분하다 — 기존 패턴을 그대로 재사용하며, 새로운 에러 표현 방식을 도입하지 않는다(`plan.md` M1).
- `isConnectorError` 타입 가드는 신규 사유를 추가해도 수정이 필요 없다 — 구조적 타이핑이므로 `reason` 필드의 구체적인 리터럴 값과 무관하게 동작한다. 이는 Tier L 격상과 무관하게 이미 확인된 사실이지만, 신규 에러 사유 4개 추가가 "재정의 없는 확장"이라는 `spec.md`의 요구(§5 비기능 요구사항 "호환성")를 코드 레벨에서 충족한다는 근거가 된다.

## 6. 종합 — 설계 결정과 기존 관례의 일치 여부

| design.md 결정 | 기존 관례와 일치? | 근거 |
|---|---|---|
| D1 — `executeApprovedWrite`를 `Connector` 메서드로 | 예 | §2 — 기존 4-메서드 계약의 확장 패턴, `...Outcome` 유니언 반환 관례 |
| D1 — `proposeWrite`를 엔진 중립 순수 함수로 | 예 | §3 — `isReadOnlyQuery`가 이미 완전히 엔진 중립인 선례 |
| D2 — HMAC 내용-바인딩 토큰 | 신규 — 기존 코드에 선례 없음 | 기존 코드베이스에는 토큰/승인 개념이 전혀 없었다(이 SPEC이 최초 도입). `node:crypto` 표준 라이브러리만 사용하므로 `tech.md`의 "신규 의존성 없음" 원칙과는 일치 |
| D3 — 프로세스 로컬 single-use 추적 | 신규 — 선례 없음, 명시적 한계 공개 | §4.2 — 멀티 프로세스 보장이 필요해지면 교체한다는 `@MX:UPGRADE` 트리거로 추적 |
| D4 — Oracle `autoCommit: true` 명시 | **기존 관례로부터의 의도적 이탈** | §4 — 기존 `execute()` 호출 어디에도 옵션이 전달된 적이 없다는 사실을 확인했고, 그 이유(모두 읽기 전용)가 쓰기 경로에는 적용되지 않으므로 의도적으로 벗어난다 |

## 7. 참고

- `packages/core/src/connector/Connector.ts` (전체 49줄, 2026-12-10 시점 읽음)
- `packages/core/src/safety/readOnlyGuard.ts` (전체 55줄, 2026-12-10 시점 읽음)
- `packages/core/src/errors/ConnectorError.ts` (전체 43줄, 2026-12-10 시점 읽음)
- `packages/connector-oracle/src/OracleConnector.ts` (전체, `execute()` 호출 4곳 grep 확인, 2026-12-10 시점 읽음)
- `plan.md` §2 (핵심 설계 결정), §5 (위험 분석)
- `design.md` §2~§5 (본 리서치가 근거를 제공하는 설계 결정)
