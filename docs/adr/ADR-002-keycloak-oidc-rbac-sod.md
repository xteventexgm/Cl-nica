# ADR-002: Keycloak (OIDC/OAuth 2.0), RBAC por sede y Segregación de Funciones (SoD)

**Date**: 2026-12-24
**Status**: accepted
**Deciders**: Equipo 2A, Equipo 2B

## Context

El sistema custodia medicamentos controlados e insumos de alto costo en múltiples sedes (`sede-norte`, `sede-sur`). El enunciado exige OIDC/OAuth 2.0, RBAC, control de acceso por sede/rol, segregación de funciones y auditoría de intentos denegados (`403`).

## Decision

Se adopta **Keycloak 26** en Docker Compose con realm preconfigurado `clinica-santa-lucia` (validación RS256 vía JWKS con `jose`). En el backend se aplican tres capas: `OidcAuthGuard`, `RolesGuard` (7 roles oficiales), `assertBranchAccess` (aislamiento de sede) y verificación SoD (`requestedById !== decidedById`) tanto en el servicio de dominio como mediante `CHECK` en PostgreSQL. En ambientes `development`/`test` se habilita `AUTH_MODE=hybrid` para emitir tokens locales de prueba sin exponerlo jamás en `production`.

## Alternatives Considered

### Alternative 1: Better Auth embebido
- **Pros**: Menos contenedores en Docker.
- **Cons**: Menor alineación con estándares empresariales OIDC/OAuth 2.0 multi-canal (web Next.js + móvil Expo + API NestJS).
- **Why not**: Keycloak resuelve SSO real entre web, móvil y API con realm reproducible por JSON.

### Alternative 2: JWT propio con contraseñas en BD
- **Pros**: Implementación simple.
- **Cons**: No cumple OIDC/OAuth 2.0 requerido por la Sección 6.
- **Why not**: Descartado por requisito normativo.

## Consequences

### Positive
- SSO estándar entre web y móvil; auditoría automática de todo rechazo `403`.
- SoD inquebrantable incluso ante bugs de aplicación gracias al constraint SQL.

### Negative
- Keycloak consume memoria adicional en Docker en desarrollo.

### Risks
- Exposición accidental de `dev-token` en producción: mitigado bloqueando el endpoint cuando `NODE_ENV === 'production'` o `AUTH_MODE === 'oidc'`.
