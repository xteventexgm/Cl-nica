# ADR-005: Redis para caché/rate limiting/SSE PubSub, CORS explícito y ambientes

**Date**: 2026-12-24
**Status**: accepted
**Deciders**: Equipo 2A

## Context

El enunciado (§6 y §8) exige Redis para caché/rate limiting/coordinación, protección contra abuso, CORS explícito y configuración separada para `development`, `test` y `production`.

## Decision

Se incorpora **Redis 7** (`ioredis`) para: (1) almacenamiento de rate limiting distribuido (`@nestjs/throttler`), (2) candados temporales de concurrencia en `Idempotency-Key` y deduplicación rápida, (3) caché TTL corto en KPIs/catálogos y (4) canal Pub/Sub para distribuir alertas SSE por sede. Ante una caída momentánea de Redis, el servicio degrada de forma controlada con respaldo local sin tumbar transacciones críticas. Todas las variables de entorno se validan al arranque con **Zod** y `CORS_ORIGINS` se define explícitamente sin comodín `*` con credenciales.

## Alternatives Considered

### Alternative 1: Solo caché y rate limiting en memoria del proceso Node
- **Pros**: Cero infraestructura adicional.
- **Cons**: No comparte estado entre réplicas ni entre `backend` e `iot-ingest`, y no cumple la capa Redis de la Sección 6.
- **Why not**: Insuficiente para coordinación multi-servicio y SSE distribuido.

## Consequences

### Positive
- Protección uniforme contra abuso y baja latencia en deduplicación/SSE.
- Arranque *fail-fast* ante variables de entorno mal configuradas.

### Negative
- Requiere gestionar estrategia de invalidación de caché y fallback ante desconexión.

### Risks
- Caída de Redis bloqueando la API: mitigado con `enableOfflineQueue: false`, `maxRetriesPerRequest: 1` y fallback degradado.
