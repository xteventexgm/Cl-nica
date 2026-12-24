# ADR-004: Mensajería empresarial con RabbitMQ, Transactional Outbox y DLQ

**Date**: 2026-12-24
**Status**: accepted
**Deciders**: Equipo 2A, Equipo 1, Equipo 3B

## Context

El sistema integra múltiples flujos asíncronos entre equipos: alertas `WithdrawalWithoutEncounter` (R1 → n8n F1), escalamiento `ApprovalEscalationDue` (F2), compensaciones `BillingFailed`, consumo de `TemperatureOutOfRange` (R3 → cuarentena ERP + reposición SCM) y comandos `cmd/bloqueo` hacia dispositivos IoT.

## Decision

Se usa **RabbitMQ** con exchange tipo `topic` (`sig.events`), Dead Letter Exchange (`sig.events.dlx`) y patrón **Transactional Outbox** (`outbox_events` + worker con `FOR UPDATE SKIP LOCKED`, backoff exponencial hasta 5 intentos y paso a `FAILED_DLQ`). Los consumidores registran cada `eventId` en `processed_events` para garantizar idempotencia.

## Alternatives Considered

### Alternative 1: Apache Kafka
- **Pros**: Alto throughput para streams masivos.
- **Cons**: Mayor complejidad operativa y consumo de recursos desproporcionado para el volumen de una clínica de 2 sedes.
- **Why not**: RabbitMQ ofrece enrutamiento por routing keys, DLQ nativo y menor huella en Docker Compose.

### Alternative 2: Publicación directa en RabbitMQ dentro de cada servicio HTTP
- **Pros**: Menos tablas.
- **Cons**: Riesgo de inconsistencia dual-write si el commit en PostgreSQL triunfa pero RabbitMQ cae (o viceversa).
- **Why not**: El patrón Outbox garantiza atomicidad entre estado de BD y emisión de eventos, y habilita degradación controlada cuando RabbitMQ no responde.

## Consequences

### Positive
- Ningún evento crítico se pierde ante caídas temporales de RabbitMQ o n8n.
- Trazabilidad completa al propagar `traceId` dentro de cada evento.

### Negative
- Consistencia eventual de milisegundos/segundos en reacciones asíncronas.

### Risks
- Crecimiento de `outbox_events` / `processed_events`: mitigado mediante índice parcial en `PENDING` y política documentada de archivado.
