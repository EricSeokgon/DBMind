import { describe, expect, it } from "vitest";
import { isReadOnlyQuery, assertReadOnlyQuery, ReadOnlyViolationError } from "../src/safety/readOnlyGuard.js";

describe("isReadOnlyQuery (REQ-009 — whitelist-based read-only boundary)", () => {
  it.each([
    "SELECT * FROM users",
    "select id, email from users where id = 1",
    "  SELECT 1  ",
    "WITH recent AS (SELECT * FROM orders) SELECT * FROM recent"
  ])("accepts a plain SELECT / CTE statement: %s", (sql) => {
    expect(isReadOnlyQuery(sql)).toBe(true);
  });

  it.each([
    "DROP TABLE users",
    "DELETE FROM users WHERE id = 1",
    "UPDATE users SET email = 'x' WHERE id = 1",
    "INSERT INTO users (email) VALUES ('x')",
    "TRUNCATE TABLE users",
    "ALTER TABLE users ADD COLUMN foo text",
    "CREATE TABLE evil (id int)",
    "GRANT ALL ON users TO public"
  ])("rejects DDL/DML statement: %s", (sql) => {
    expect(isReadOnlyQuery(sql)).toBe(false);
  });

  it("rejects a stacked statement that appends DDL/DML after a valid SELECT", () => {
    expect(isReadOnlyQuery("SELECT * FROM users; DROP TABLE users;")).toBe(false);
  });

  it("rejects a statement that hides DDL/DML behind a SQL comment", () => {
    expect(isReadOnlyQuery("SELECT * FROM users; /* sneaky */ DELETE FROM users")).toBe(false);
  });

  it("rejects empty or whitespace-only input", () => {
    expect(isReadOnlyQuery("")).toBe(false);
    expect(isReadOnlyQuery("   ")).toBe(false);
  });

  it("rejects a non-SELECT/WITH statement even with no recognizable keyword", () => {
    expect(isReadOnlyQuery("EXPLAIN SELECT * FROM users")).toBe(false);
  });
});

describe("assertReadOnlyQuery (throws ReadOnlyViolationError on violation)", () => {
  it("does not throw for a valid SELECT", () => {
    expect(() => assertReadOnlyQuery("SELECT 1")).not.toThrow();
  });

  it("throws ReadOnlyViolationError for DROP TABLE", () => {
    expect(() => assertReadOnlyQuery("DROP TABLE users")).toThrow(ReadOnlyViolationError);
  });
});
