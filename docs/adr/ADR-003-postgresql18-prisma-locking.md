# ADR-003: PostgreSQL 18.x + Prisma ORM, bloqueo `SELECT ... FOR UPDATE` e índices explicables

**Date**: 2026-12-24
**Status**: accepted
**Deciders**: Equipo 2A, Equipo 1, Equipo 3A

## Context

El SIG maneja inventario crítico con alta concurrencia (prueba de carga de 50 retiros simultáneos sobre 10 unidades sin sobreventa), lógica FEFO por fecha de vencimiento, telemetría histórica IoT y 10 vistas SQL para KPIs (consumidas por API, Next.js y Metabase).

## Decision

Se utiliza **PostgreSQL 18.x** con **Prisma ORM** como capa principal de acceso tipado y migraciones versionadas (`prisma migrate deploy` en CI/prod). Para operaciones de concurrencia crítica de inventario se ejecutan transacciones interactivas Prisma con bloqueo pesimista explícito (`SELECT ... FROM inventory_batches WHERE id = $1 FOR UPDATE`) reforzado por `CHECK (quantity_available >= 0)` en PostgreSQL. Los índices críticos (`idx_batches_fefo`, `idx_iot_telemetry_device_ts`) y las 10 vistas KPI se versionan en SQL explícito y se validan con `EXPLAIN ANALYZE`.

## Alternatives Considered

### Alternative 1: Drizzle ORM
- **Pros**: Sintaxis cercana a SQL puro.
- **Cons**: Los planes v2.0 de los 3 equipos estandarizan Prisma como esquema único compartido y diccionario de datos oficial.
- **Why not**: Prisma unifica los 3 equipos y cumple directamente la Sección 6 del enunciado.

### Alternative 2: Bloqueo optimista sin `FOR UPDATE`
- **Pros**: Menor contención en lecturas.
- **Cons**: Bajo ráfagas simultáneas (50 retiros sobre el mismo lote) produce cascadas de reintentos y latencia errática.
- **Why not**: `SELECT ... FOR UPDATE` garantiza serialización determinística por fila de lote.

## Consequences

### Positive
- Cero sobreventa garantizada por transacción + constraint SQL; tipado fuerte end-to-end.
- Fuente única de verdad para los 10 KPIs en Metabase, Next.js y Asistente IA.

### Negative
- Restricciones avanzadas (`CHECK`, triggers *append-only*, vistas SQL) requieren script SQL complementario a `schema.prisma`.

### Risks
- Timeouts de transacciones interactivas de Prisma (5 s por defecto): mitigado manteniendo toda llamada externa (RabbitMQ, MinIO, HTTP) fuera de `$transaction` y usando Transactional Outbox.
