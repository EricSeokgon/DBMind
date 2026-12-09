/**
 * executeCrossEngineQuery — core orchestration for merging two
 * already-decomposed per-engine subqueries at the application level
 * (SPEC-DB-003 REQ-001, REQ-003 through REQ-008, REQ-012, REQ-013,
 * REQ-014, REQ-015).
 */
// @MX:ANCHOR: [AUTO] packages/core의 cross-engine 병합 공개 진입점
// @MX:REASON: fan_in >= 3 예상 — 통합 테스트, 향후 MCP 노출 SPEC, 그리고 이
// 함수를 소비하는 애플리케이션 코드가 모두 이 시그니처에 의존한다. 시그니처
// 변경은 다운스트림 SPEC의 재작업을 유발한다.
// @MX:SPEC: SPEC-DB-003 REQ-001
import { createConnectorError, isConnectorError } from "../errors/ConnectorError.js";
import type { ConnectorError } from "../errors/ConnectorError.js";
import type { ExecuteReadQueryOutcome, QueryResult } from "../connector/Connector.js";
import { checkJoinKeyCompatibility, familyOf } from "./compatibility.js";
import type { NeutralTypeFamily } from "./compatibility.js";
import { normalizeJoinKeyValue } from "./normalize.js";
import { createCrossEngineError, isCrossEngineError } from "./types.js";
import type {
  CrossEngineOutcome,
  CrossEngineQueryResult,
  CrossEngineSubquery,
  JoinSpec
} from "./types.js";

/** Converts a Promise.allSettled result into the existing outcome shape, defensively wrapping a rejection. */
function settledToOutcome(
  settled: PromiseSettledResult<ExecuteReadQueryOutcome>
): ExecuteReadQueryOutcome {
  if (settled.status === "fulfilled") {
    return settled.value;
  }
  return createConnectorError("unknown", String(settled.reason));
}

function namespacedColumns(prefix: "left" | "right", columns: string[]): string[] {
  return columns.map((name) => `${prefix}.${name}`);
}

/**
 * Merges two already-fetched {@link QueryResult}s at the application level
 * (REQ-014 — no SQL-level join is ever constructed). The smaller/right side
 * is indexed into a hash map so the merge runs in O(n+m), not O(n*m)
 * (plan.md §5 risk mitigation). A `null` join-key value never matches
 * anything, matching standard SQL NULL-comparison semantics.
 */
function mergeRows(
  left: QueryResult,
  right: QueryResult,
  leftJoinKeyColumn: string,
  rightJoinKeyColumn: string,
  join: JoinSpec,
  leftFamily: NeutralTypeFamily,
  rightFamily: NeutralTypeFamily
): { columns: string[]; rows: unknown[][] } {
  const leftKeyIdx = left.columns.indexOf(leftJoinKeyColumn);
  const rightKeyIdx = right.columns.indexOf(rightJoinKeyColumn);

  const rightBuckets = new Map<string, unknown[][]>();
  for (const row of right.rows) {
    const normalized = normalizeJoinKeyValue(row[rightKeyIdx], rightFamily, join.coerce);
    if (normalized === null) {
      continue;
    }
    const key = String(normalized);
    const bucket = rightBuckets.get(key);
    if (bucket) {
      bucket.push(row);
    } else {
      rightBuckets.set(key, [row]);
    }
  }

  const columns = [...namespacedColumns("left", left.columns), ...namespacedColumns("right", right.columns)];
  const rows: unknown[][] = [];
  const rightNullFill = right.columns.map(() => null);

  for (const leftRow of left.rows) {
    const normalized = normalizeJoinKeyValue(leftRow[leftKeyIdx], leftFamily, join.coerce);
    const matches = normalized === null ? undefined : rightBuckets.get(String(normalized));

    if (matches && matches.length > 0) {
      for (const rightRow of matches) {
        rows.push([...leftRow, ...rightRow]);
      }
    } else if (join.type === "left") {
      rows.push([...leftRow, ...rightNullFill]);
    }
    // inner join with no match: the row is simply omitted.
  }

  return { columns, rows };
}

/**
 * Merges two already-decomposed per-engine subqueries, executed
 * concurrently against their respective connectors (REQ-003). Natural
 * language is never processed — each subquery's SQL string is forwarded to
 * its connector's `executeReadQuery` unmodified (REQ-013), and no SQL-level
 * cross-engine join is ever constructed (REQ-014); the existing
 * `executeReadQuery` read-only boundary (SPEC-DB-001 REQ-009) is untouched
 * and any rejection propagates as-is (REQ-015).
 */
export async function executeCrossEngineQuery(
  subqueries: readonly [CrossEngineSubquery, CrossEngineSubquery],
  join: JoinSpec
): Promise<CrossEngineOutcome> {
  const [left, right] = subqueries;

  // REQ-009/REQ-010/REQ-012: resolve + compare join-key type families
  // BEFORE executing either subquery.
  const compatibility = await checkJoinKeyCompatibility(
    left.connector,
    left.joinKey.joinKeySource,
    right.connector,
    right.joinKey.joinKeySource,
    join.coerce
  );
  if (isCrossEngineError(compatibility)) {
    return compatibility;
  }

  // REQ-003: concurrent execution. Promise.allSettled (not Promise.all) per
  // plan.md §3 M3, so an unexpected rejection is still reported as a
  // structured error rather than propagating an unhandled rejection.
  const [leftSettled, rightSettled] = await Promise.allSettled([
    left.connector.executeReadQuery(left.sql),
    right.connector.executeReadQuery(right.sql)
  ]);

  const leftOutcome = settledToOutcome(leftSettled);
  const rightOutcome = settledToOutcome(rightSettled);

  const leftFailed = isConnectorError(leftOutcome);
  const rightFailed = isConnectorError(rightOutcome);

  // REQ-007/REQ-008: either side failing is reported explicitly; the
  // successful side's rows are never returned alone.
  if (leftFailed || rightFailed) {
    const failedSide: "left" | "right" = leftFailed ? "left" : "right";
    const connectorError = (leftFailed ? leftOutcome : rightOutcome) as ConnectorError;
    return createCrossEngineError(
      "subquery_failed",
      `${failedSide} subquery failed: ${connectorError.message}`,
      { failedSide, connectorError }
    );
  }

  const leftResult = leftOutcome as QueryResult;
  const rightResult = rightOutcome as QueryResult;
  const leftFamily = familyOf(compatibility.leftType);
  const rightFamily = familyOf(compatibility.rightType);

  const { columns, rows } = mergeRows(
    leftResult,
    rightResult,
    left.joinKey.joinKeyColumn,
    right.joinKey.joinKeyColumn,
    join,
    leftFamily,
    rightFamily
  );

  const result: CrossEngineQueryResult = { columns, rows };
  if (join.diagnostics) {
    // REQ-011 — optional, non-blocking per-engine pre-merge row counts.
    result.diagnostics = {
      leftRowCount: leftResult.rows.length,
      rightRowCount: rightResult.rows.length
    };
  }
  return result;
}
