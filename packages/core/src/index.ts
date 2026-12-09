export type {
  Connector,
  ConnectionConfig,
  ConnectionSuccess,
  ConnectOutcome,
  QueryResult,
  ExecuteReadQueryOutcome,
  IntrospectSchemaOutcome
} from "./connector/Connector.js";
export { isConnectionSuccess } from "./connector/Connector.js";

export type {
  NeutralColumnType,
  ColumnIR,
  PrimaryKeyIR,
  ForeignKeyIR,
  IndexIR,
  TableIR,
  EngineName,
  SchemaIR
} from "./schema/ir.js";
export { createEmptySchemaIR } from "./schema/ir.js";

export type { ConnectorErrorReason, ConnectorError } from "./errors/ConnectorError.js";
export { createConnectorError, isConnectorError } from "./errors/ConnectorError.js";

export { isReadOnlyQuery, assertReadOnlyQuery, ReadOnlyViolationError } from "./safety/readOnlyGuard.js";

export type { CredentialStore } from "./credentials/CredentialStore.js";
export { EnvCredentialStore } from "./credentials/EnvCredentialStore.js";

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
  CrossEngineOutcome,
  NeutralTypeFamily,
  JoinKeyTypeResolution,
  JoinKeyCompatibility,
  JoinKeyCompatibilityOutcome,
  NormalizedJoinKeyValue
} from "./cross-engine/index.js";
export {
  createCrossEngineError,
  isCrossEngineError,
  familyOf,
  resolveJoinKeyType,
  checkJoinKeyCompatibility,
  normalizeByFamily,
  normalizeByCoercion,
  normalizeJoinKeyValue,
  executeCrossEngineQuery
} from "./cross-engine/index.js";
