/**
 * Family-based and coercion-based join-key value normalization (SPEC-DB-003
 * REQ-006, REQ-012).
 *
 * Absorbs driver-specific representation differences within an
 * already-compatible type family (e.g. Oracle Thin mode returning NUMBER as
 * a string) — spec.md §5 "값 정규화". IR type comparison (compatibility.ts)
 * rejects fundamentally different families; this module absorbs
 * same-family representation differences — the two mechanisms cover
 * distinct failure modes (plan.md §2.3).
 */
import type { CoercionDirective } from "./types.js";
import type { NeutralTypeFamily } from "./compatibility.js";

export type NormalizedJoinKeyValue = string | number | boolean | null;

/** Normalizes a join-key value per its neutral-type family (REQ-006). */
export function normalizeByFamily(value: unknown, family: NeutralTypeFamily): NormalizedJoinKeyValue {
  if (value === null || value === undefined) {
    return null;
  }
  switch (family) {
    case "numeric":
      return Number(value as string | number);
    case "textual":
      return String(value).trim();
    case "temporal":
      return new Date(value as string | number | Date).toISOString();
    case "boolean":
      return Boolean(value);
    case "opaque":
    default:
      return String(value);
  }
}

/** Normalizes a join-key value per an explicit coercion directive (REQ-012). */
export function normalizeByCoercion(value: unknown, coerce: CoercionDirective): NormalizedJoinKeyValue {
  if (value === null || value === undefined) {
    return null;
  }
  if (coerce === "toString") {
    return String(value).trim();
  }
  return Number(value as string | number);
}

/**
 * Normalizes a join-key value, preferring an explicit coercion directive
 * over the family-derived rule when one is supplied.
 */
export function normalizeJoinKeyValue(
  value: unknown,
  family: NeutralTypeFamily,
  coerce?: CoercionDirective
): NormalizedJoinKeyValue {
  return coerce ? normalizeByCoercion(value, coerce) : normalizeByFamily(value, family);
}
