/**
 * Write-statement classifier (SPEC-DB-005 REQ-007/REQ-018) — the mirror-image
 * safety gate to {@link ../safety/readOnlyGuard.ts}'s `isReadOnlyQuery`.
 *
 * This file is an INDEPENDENT reimplementation, not a reuse of
 * `readOnlyGuard.ts` (SPEC-DB-005 REQ-013/REQ-014: that file is not modified,
 * not imported from, and not weakened by this SPEC — the read-only boundary
 * and the write-approval gate are two separate, co-existing safety nets).
 *
 * Structure mirrors `readOnlyGuard.ts`'s 4-step shape with the allow/deny
 * roles inverted:
 *   1. Strip SQL comments (prevents a forbidden keyword from hiding in one).
 *   2. Single-statement check (reject stacked `;`-separated statements —
 *      this is what rejects AC-008's "DELETE FROM logs; DROP TABLE logs").
 *   3. Whitelist check, reversed: the statement must begin with a single
 *      DDL/DML write keyword (INSERT/UPDATE/DELETE/CREATE/ALTER/DROP/
 *      TRUNCATE/MERGE) rather than SELECT/WITH. Because this whitelist is
 *      mutually exclusive with the read-only whitelist, a plain SELECT/WITH
 *      query is already rejected here — no separate blacklist pass is
 *      needed (design.md §2.3; Enforce Simplicity, no redundant check).
 */

const WRITE_KEYWORD_PREFIX =
  /^(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE|MERGE)\b/i;

/** Strip SQL line comments and block comments (same technique as readOnlyGuard.ts,
 * independently reimplemented here per REQ-013/REQ-014). */
function stripSqlComments(sql: string): string {
  return sql.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/--.*$/gm, " ");
}

/**
 * TRUE only for a single DDL/DML write statement (INSERT/UPDATE/DELETE/
 * CREATE/ALTER/DROP/TRUNCATE/MERGE) with no stacked second statement.
 * FALSE for SELECT/WITH queries, empty/blank input, and stacked statements.
 */
export function isWriteStatement(sql: string): boolean {
  const cleaned = stripSqlComments(sql).trim();
  if (cleaned.length === 0) return false;

  // Reject stacked statements: a write statement must be the ONLY
  // non-empty segment after splitting on `;` (prevents "DELETE ...; DROP ...").
  const segments = cleaned
    .split(";")
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (segments.length !== 1) return false;

  const statement = segments[0] ?? "";

  return WRITE_KEYWORD_PREFIX.test(statement);
}

export class NotAWriteStatementError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotAWriteStatementError";
  }
}

/** Throws {@link NotAWriteStatementError} when `sql` fails {@link isWriteStatement}. */
export function assertWriteStatement(sql: string): void {
  if (!isWriteStatement(sql)) {
    throw new NotAWriteStatementError(
      "not a write statement: input is not a single classifiable DDL/DML statement " +
        "(a SELECT/WITH query, a stacked multi-statement string, or an empty/blank string)"
    );
  }
}
