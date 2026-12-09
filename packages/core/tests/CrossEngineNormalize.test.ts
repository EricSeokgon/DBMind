import { describe, expect, it } from "vitest";
import {
  normalizeByCoercion,
  normalizeByFamily,
  normalizeJoinKeyValue
} from "../src/cross-engine/normalize.js";

describe("normalizeByFamily (REQ-006 — AC-006)", () => {
  it("normalizes numeric family values via Number() (Oracle string vs PostgreSQL number)", () => {
    expect(normalizeByFamily("42", "numeric")).toBe(42);
    expect(normalizeByFamily(42, "numeric")).toBe(42);
  });

  it("normalizes textual family values via trim-then-compare", () => {
    expect(normalizeByFamily("  abc  ", "textual")).toBe("abc");
  });

  it("normalizes temporal family values to an ISO-8601 string", () => {
    expect(normalizeByFamily("2026-01-01T00:00:00.000Z", "temporal")).toBe("2026-01-01T00:00:00.000Z");
    expect(normalizeByFamily(new Date("2026-01-01T00:00:00.000Z"), "temporal")).toBe(
      "2026-01-01T00:00:00.000Z"
    );
  });

  it("normalizes boolean family values", () => {
    expect(normalizeByFamily(1, "boolean")).toBe(true);
    expect(normalizeByFamily(0, "boolean")).toBe(false);
  });

  it("returns null for null/undefined input regardless of family", () => {
    expect(normalizeByFamily(null, "numeric")).toBeNull();
    expect(normalizeByFamily(undefined, "textual")).toBeNull();
  });
});

describe("normalizeByCoercion (REQ-012)", () => {
  it("coerces to a trimmed string", () => {
    expect(normalizeByCoercion(42, "toString")).toBe("42");
    expect(normalizeByCoercion("  42  ", "toString")).toBe("42");
  });

  it("coerces to a number", () => {
    expect(normalizeByCoercion("42", "toNumber")).toBe(42);
  });

  it("returns null for null/undefined input regardless of directive", () => {
    expect(normalizeByCoercion(null, "toString")).toBeNull();
    expect(normalizeByCoercion(undefined, "toNumber")).toBeNull();
  });
});

describe("normalizeJoinKeyValue (coercion takes precedence over the family rule)", () => {
  it("uses the coercion directive when supplied, ignoring family", () => {
    expect(normalizeJoinKeyValue(42, "textual", "toNumber")).toBe(42);
  });

  it("falls back to the family rule when no coercion is supplied", () => {
    expect(normalizeJoinKeyValue("  abc  ", "textual")).toBe("abc");
  });
});
