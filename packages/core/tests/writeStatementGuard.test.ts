import { describe, expect, it } from "vitest";
import {
  isWriteStatement,
  assertWriteStatement,
  NotAWriteStatementError
} from "../src/safety/writeStatementGuard.js";

describe("isWriteStatement (REQ-007/REQ-018 — DDL/DML write-statement classifier)", () => {
  it.each([
    "UPDATE customers SET status = 'active' WHERE id = 1",
    "INSERT INTO users (email) VALUES ('x')",
    "DELETE FROM users WHERE id = 1",
    "CREATE TABLE evil (id int)",
    "ALTER TABLE orders ADD (note VARCHAR2(200))",
    "DROP TABLE users",
    "TRUNCATE TABLE users",
    "  update users set x = 1  "
  ])("accepts a single DDL/DML write statement: %s", (sql) => {
    expect(isWriteStatement(sql)).toBe(true);
  });

  it.each([
    "SELECT * FROM customers",
    "WITH recent AS (SELECT * FROM orders) SELECT * FROM recent",
    "  SELECT 1  "
  ])("rejects a read-only SELECT/WITH statement (would route through executeReadQuery instead): %s", (sql) => {
    expect(isWriteStatement(sql)).toBe(false);
  });

  it("rejects a stacked multi-statement string (AC-008)", () => {
    expect(isWriteStatement("DELETE FROM logs; DROP TABLE logs")).toBe(false);
  });

  it("rejects a statement that hides a second statement behind a SQL comment", () => {
    expect(isWriteStatement("DELETE FROM logs; /* sneaky */ DROP TABLE logs")).toBe(false);
  });

  it("rejects empty or whitespace-only input", () => {
    expect(isWriteStatement("")).toBe(false);
    expect(isWriteStatement("   ")).toBe(false);
  });

  it("rejects a non-write, non-read statement with no recognizable write keyword", () => {
    expect(isWriteStatement("EXPLAIN SELECT * FROM users")).toBe(false);
  });
});

describe("assertWriteStatement (throws NotAWriteStatementError on violation)", () => {
  it("does not throw for a valid DDL/DML statement", () => {
    expect(() => assertWriteStatement("DELETE FROM users WHERE id = 1")).not.toThrow();
  });

  it("throws NotAWriteStatementError for a SELECT statement", () => {
    expect(() => assertWriteStatement("SELECT * FROM users")).toThrow(NotAWriteStatementError);
  });

  it("throws NotAWriteStatementError for a stacked multi-statement string", () => {
    expect(() => assertWriteStatement("DELETE FROM logs; DROP TABLE logs")).toThrow(
      NotAWriteStatementError
    );
  });
});
