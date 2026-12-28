# SIG — Custodia de Medicamentos Controlados e Insumos de Alto Costo (Clínica Santa Lucía)

Sistema de Información Gerencial (SIG) empresarial que integra operación transaccional (CRM, ERP con FEFO, SCM, facturación simulada y aprobaciones), telemetría IoT en tiempo real (MQTT 5.0 / EMQX), analítica BI con drill-down, modelo predictivo, asistente gerencial con IA (RBAC en consulta) y automatizaciones (n8n).

## Estructura del Repositorio

```text
Cl-nica/
├── backend/                 # Equipo 2A — API de dominio SIG, BD PostgreSQL 18, Outbox/RabbitMQ, SSE, IA y Observabilidad
│   ├── src/
│   │   ├── common/          # Guards (OIDC, RBAC, Sede, SoD), interceptors, filtros, idempotencia
│   │   ├── config/          # Configuración tipada por ambiente (development, test, production)
│   │   ├── database/        # Esquema, migraciones automáticas y seeds reproducibles
│   │   ├── messaging/       # Transactional Outbox, publicador/consumidores RabbitMQ y DLQ
│   │   ├── observability/   # OpenTelemetry (trazas/métricas) y logs estructurados con trace_id
│   │   └── modules/         # identity, crm, erp, withdrawals, billing, scm, workflow, documents, audit, iot, analytics, ai, health
│   └── test/                # unit/, integration/, security/ (autorización negativa 403)
├── frontend/                # Equipo 2B — Interfaces Web y Móvil sobre la misma API /api/v1
│   ├── web/                 # Aplicación Web (React 19 + Next.js 16 / TypeScript)
│   └── mobile/              # Aplicación Móvil (React Native + Expo + TypeScript)
├── iot/                     # Equipo 1 — Capa IoT, Broker EMQX, Ingesta y Reglas R1–R4
│   ├── firmware/            # Firmware ESP32 (RFID, temperatura, puerta, buffer local, LWT)
│   ├── simulator/           # Simulador de dispositivos y fallas (desconexión, fuera de rango)
│   ├── ingest/              # Servicio iot-ingest desacoplado + worker de reglas
│   └── broker/              # Configuración EMQX 5.8 (TLS/MQTTS, usuarios, ACL por tópico)
├── automatizaciones/        # Equipo 3B — Flujos n8n (F1–F7) y respaldos automatizados
│   ├── n8n/                 # Exportaciones JSON de flujos F1–F7 y webhooks
│   └── backups/             # Scripts pg_dump / pg_restore y verificación de respaldo
├── analitica/               # Equipo 3A — BI, KPIs, Modelo Predictivo y Evaluación IA
│   ├── bi/                  # Vistas SQL de los 9 KPI, ETL/ELT y tableros BI
│   ├── predictivo/          # Modelo de pronóstico en Python (MAPE vs promedio móvil)
│   └── evaluacion-ia/       # Batería de 20 preguntas + pruebas de seguridad y prompt injection
├── infra/                   # Infraestructura reproducible y despliegue
│   ├── docker/              # Docker Compose (PostgreSQL 18, Redis, RabbitMQ, EMQX, MinIO, Keycloak, OTel, n8n)
│   ├── observability/       # Configuración OpenTelemetry Collector, métricas y dashboards de salud
│   └── deploy/              # Manifiestos y guías de despliegue en nube
├── tests/                   # Pruebas transversales de calidad
│   ├── e2e/                 # Playwright (≥ 3 flujos críticos)
│   ├── load/                # k6 (concurrencia de inventario 50 vs 10; ingesta IoT 500 msg/min)
│   ├── mqtt/                # Pruebas MQTT (QoS, ACL denegada, reconexión)
│   └── security/            # Matriz rol × endpoint (403) y auditoría de secretos/dependencias
├── docs/                    # Documentación técnica, académica y contratos entre equipos
│   ├── adr/                 # Architecture Decision Records (ADR-001..007, ADR-IoT-1..4)
│   ├── api/                 # Contrato OpenAPI (/api/v1) y registro de cambios
│   ├── arquitectura/        # Diagramas C4, despliegue, modelo y diccionario de datos
│   ├── bpmn/                # Modelos BPMN AS-IS / TO-BE y matriz de trazabilidad
│   ├── equipos/             # Checklists firmados y responsables por equipo
│   └── manuales/            # Instalación, despliegue, usuario, dispositivo y gerencia
└── .github/workflows/       # CI/CD: lint, pruebas, build, auditoría de dependencias y gitleaks
```

## Contratos y Documentación para el Equipo

- **Guía completa del Backend para Frontend (Web, Móvil e IAs):** [docs/api/BACKEND_GUIA_FRONTEND.md](docs/api/BACKEND_GUIA_FRONTEND.md)
- **Tipos TypeScript oficiales de la API (`/api/v1`):** [docs/api/api-types.ts](docs/api/api-types.ts)
- **Especificación OpenAPI 3.1 (56 rutas):** [docs/api/openapi.json](docs/api/openapi.json) y resumen de eventos/MQTT en [docs/api/contracts.md](docs/api/contracts.md)
- **Guías de arranque local:** [backend/README.md](backend/README.md), [frontend/web/README.md](frontend/web/README.md) y [frontend/mobile/README.md](frontend/mobile/README.md)
- **Manual de usuario móvil (Expo / React Native):** [docs/manuales/MANUAL_MOVIL_EXPO.md](docs/manuales/MANUAL_MOVIL_EXPO.md)
- **Decisiones de arquitectura (ADR-001 a ADR-007):** [docs/adr/README.md](docs/adr/README.md)

## Convenciones de Trabajo en Equipo

- **Contratos entre equipos**: Cualquier cambio en endpoints `/api/v1`, eventos RabbitMQ o tópicos MQTT debe documentarse en `docs/api/` y en el ADR correspondiente en `docs/adr/` el mismo día.
- **Secretos**: Ninguna credencial, token o certificado privado se sube al repositorio (validado con `gitleaks` en CI). Usar siempre `.env.example`.
- **Revisiones**: Pull Requests enfocados (idealmente ≤ 400 líneas) revisados por el par del equipo y un integrante de otro equipo.
