# Architecture Decision Records (ADRs) — SIG Clínica Santa Lucía

Registro oficial de decisiones arquitectónicas del proyecto **20397.09.A.D.26-2**.

| ADR | Título | Estado | Fecha | Responsable |
|---|---|---|---|---|
| [ADR-001](ADR-001-nestjs-modular-backend.md) | Node.js 24 LTS + NestJS 11 + TypeScript y API `/api/v1` | accepted | 2026-12-24 | Equipo 2A |
| [ADR-002](ADR-002-keycloak-oidc-rbac-sod.md) | Keycloak OIDC/OAuth 2.0, RBAC por sede y Segregación de Funciones (SoD) | accepted | 2026-12-24 | Equipo 2A |
| [ADR-003](ADR-003-postgresql18-prisma-locking.md) | PostgreSQL 18.x + Prisma ORM, bloqueo `FOR UPDATE` e índices explicables | accepted | 2026-12-24 | Equipo 2A |
| [ADR-004](ADR-004-rabbitmq-transactional-outbox.md) | RabbitMQ, Transactional Outbox, reintentos y DLQ | accepted | 2026-12-24 | Equipo 2A |
| [ADR-005](ADR-005-redis-rate-limiting-cors-env.md) | Redis para caché/rate limiting, CORS explícito y ambientes | accepted | 2026-12-24 | Equipo 2A |
| [ADR-006](ADR-006-minio-s3-documents-sha256.md) | Gestión documental y evidencias en MinIO (S3) con integridad SHA-256 | accepted | 2026-12-24 | Equipo 2A |
| [ADR-007](ADR-007-ai-provider-port-rbac-risks.md) | Capa desacoplada `AiProviderPort`, RBAC en consulta y análisis de riesgos IA | accepted | 2026-12-24 | Equipo 2A + 3A |
