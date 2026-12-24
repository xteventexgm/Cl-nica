# ADR-001: Node.js 24 LTS + NestJS 11 + TypeScript con arquitectura modular por dominios

**Date**: 2026-12-24
**Status**: accepted
**Deciders**: Equipo 2A (Backend), Equipo 2B (Front/Móvil), Equipo 1, Equipo 3

## Context

El SIG de Clínica Santa Lucía requiere 13 dominios empresariales integrados (Identidad, CRM 360°, ERP/FEFO, SCM, Retiros, Facturación, Workflow SoD, Documentos, Auditoría, IoT, Analytics, IA y Salud), contrato OpenAPI versionado (`/api/v1`) para desbloquear web/móvil y analítica en paralelo, y cumplimiento estricto de la Sección 6 del enunciado oficial.

## Decision

Se adopta **Node.js 24 LTS + NestJS 11 + TypeScript (`strict: true`)** con arquitectura de monolito modular por dominios (`backend/src/modules/*`), validación de DTOs (`class-validator`), API REST versionada (`/api/v1`) y generación automática de OpenAPI 3.1 (`@nestjs/swagger`).

## Alternatives Considered

### Alternative 1: Bun + Hono
- **Pros**: Arranque muy rápido y baja sobrecarga.
- **Cons**: Diverge explícitamente del requisito obligatorio de Node.js 24 LTS + NestJS 11 del enunciado; menor estandarización nativa para DI, Guards, Interceptors y Swagger empresarial.
- **Why not**: Incumpliría la rúbrica tecnológica del curso.

### Alternative 2: Microservicios independientes por cada dominio
- **Pros**: Escalado independiente por módulo.
- **Cons**: Sobrecarga operativa excesiva para 1 desarrollador backend; transacciones distribuidas innecesarias entre ERP, Retiros y Facturación.
- **Why not**: Un monolito modular desacoplado vía eventos RabbitMQ ofrece límites claros sin complejidad accidental (solo `iot-ingest` del Equipo 1 se ejecuta como servicio desacoplado).

## Consequences

### Positive
- Cumplimiento 100 % del enunciado y contratos uniformes para Next.js 16, Expo SDK 57, n8n y Equipo 3.
- Inyección de dependencias, guards globales (OIDC/RBAC/SoD) e interceptores de auditoría/trazabilidad centralizados.

### Negative
- Mayor boilerplate inicial que un framework minimalista.

### Risks
- Acoplamiento accidental entre módulos: mitigado encapsulando servicios en módulos explícitos y usando Outbox/RabbitMQ para efectos asíncronos.
