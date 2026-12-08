# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

### Added

- **SPEC-DB-001**: 이종(heterogeneous) 엔진 커넥터 및 공통 스키마 추상화 코어 — Oracle + PostgreSQL MVP.
  - `@dbmind/core` (`packages/core`): 공통 `Connector` 인터페이스(`connect`/`disconnect`/`introspectSchema`/`executeReadQuery`), 엔진 중립 스키마 IR(`SchemaIR`/`TableIR`/`ColumnIR`/`PrimaryKeyIR`/`ForeignKeyIR`/`IndexIR`), 구조화된 `ConnectorError`, read-only 경계 가드(`readOnlyGuard.ts`), `CredentialStore` 추상화 + 환경변수 기본 구현(`EnvCredentialStore`).
  - `@dbmind/connector-postgresql` (`packages/connector-postgresql`): PostgreSQL adapter (`pg.Pool` 기반), 에러 매핑, 스키마 매핑, `pg.Pool`의 네이티브 커넥션 풀링 재사용.
  - `@dbmind/connector-oracle` (`packages/connector-oracle`): Oracle adapter (`oracledb`, Thin mode — Instant Client 불필요), 에러 매핑, 스키마 매핑.
  - 인수 기준 AC-001 ~ AC-004, AC-007, AC-008, AC-010 전체 검증(모킹 기반); AC-005, AC-006 두 엔진 모두 모킹 기반 검증; AC-009(Optional, 커넥션 풀링)은 PostgreSQL 측 완료, Oracle 측은 명시적으로 비차단(non-blocking) 보류.
  - 테스트 커버리지 95.53% (threshold 85% 초과 달성), ESLint/TypeScript strict 모드 경고·에러 0건.
  - Residual-risk: 실제 PostgreSQL/Oracle 서버 대상 통합 테스트는 이번 환경에 Docker 데몬이 없어 수행되지 않음(모킹 기반 검증으로 대체); 향후 CI 환경에서 실 서버 통합 테스트 추가 권장.
