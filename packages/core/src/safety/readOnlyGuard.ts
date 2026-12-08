/**
 * Read-only boundary validator (REQ-009) — the connector-layer safety net
 * that prevents `executeReadQuery` from ever running DDL/DML. Whitelist
 * based (plan.md §5 risk mitigation: "화이트리스트 기반 검증(SELECT로 시작하는
 * 문장만 허용)"): a statement is read-only only if it is a single SELECT (or
 * a CTE beginning with WITH that eventually contains a SELECT) with no
 * forbidden DDL/DML keyword anywhere in its body, and no stacked statement.
 *
 * This is the application-level half of the safety net. plan.md §5 also
 * notes a driver-level read-only session/transaction option as a
 * complementary, independent layer — that is out of this SPEC's scope (see
 * spec.md §6 Out of Scope: write-execution flows) and is recorded as a
 * residual-risk / future-hardening note rather than implemented here.
 */

const FORBIDDEN_KEYWORDS =
  /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|TRUNCATE|GRANT|REVOKE|MERGE|REPLACE|EXEC|EXECUTE|CALL|LOCK|VACUUM|COPY)\b/i;

/** Strip SQL line comments and block comments so a forbidden statement
 * cannot be smuggled past the whitelist inside one. */
function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--.*$/gm, " ");
}

/**
 * Whitelist check: TRUE only for a single SELECT or WITH...SELECT statement
 * containing no forbidden DDL/DML keyword and no stacked second statement.
 */
export function isReadOnlyQuery(sql: string): boolean {
  const cleaned = stripSqlComments(sql).trim();
  if (cleaned.length === 0) return false;

  // Reject stacked statements: a read-only statement must be the ONLY
  // non-empty segment after splitting on `;` (prevents "SELECT ...; DROP ...").
  const segments = cleaned
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (segments.length !== 1) return false;

  const statement = segments[0] ?? "";

  if (!/^(SELECT|WITH)\b/i.test(statement)) return false;
  if (/^WITH\b/i.test(statement) && !/\bSELECT\b/i.test(statement)) return false;
  if (FORBIDDEN_KEYWORDS.test(statement)) return false;

  return true;
}

export class ReadOnlyViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReadOnlyViolationError";
  }
}

/** Throws {@link ReadOnlyViolationError} when `sql` fails {@link isReadOnlyQuery}. */
export function assertReadOnlyQuery(sql: string): void {
  if (!isReadOnlyQuery(sql)) {
    throw new ReadOnlyViolationError(
      `read-only boundary violation: statement is not a whitelisted SELECT/WITH query`
    );
  }
}
