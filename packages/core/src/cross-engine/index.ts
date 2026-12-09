/** Public exports for the cross-engine query merge capability (SPEC-DB-003). */
export type {
  CrossEngineSubquery,
  JoinKeySource,
  JoinKeySpec,
  CoercionDirective,
  JoinSpec,
  CrossEngineDiagnostics,
  CrossEngineQueryResult,
  CrossEngineErrorReason,
  CrossEngineError,
  CrossEngineOutcome
} from "./types.js";
export { createCrossEngineError, isCrossEngineError } from "./types.js";

export type {
  NeutralTypeFamily,
  JoinKeyTypeResolution,
  JoinKeyCompatibility,
  JoinKeyCompatibilityOutcome
} from "./compatibility.js";
export { familyOf, resolveJoinKeyType, checkJoinKeyCompatibility } from "./compatibility.js";

export type { NormalizedJoinKeyValue } from "./normalize.js";
export { normalizeByFamily, normalizeByCoercion, normalizeJoinKeyValue } from "./normalize.js";

export { executeCrossEngineQuery } from "./executeCrossEngineQuery.js";
