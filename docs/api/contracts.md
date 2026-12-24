# Contratos de Integración entre Equipos — SIG Clínica Santa Lucía (v2.0)

Documento de referencia compartido entre **Equipo 1 (IoT)**, **Equipo 2 (Front/Back)** y **Equipo 3 (Analítica/n8n)**.
La especificación OpenAPI 3.1 generada automáticamente se exporta en [`openapi.json`](openapi.json) y se consulta en vivo en `http://localhost:3001/api/docs`.

---

## 1. API REST Versionada (`/api/v1`)

- **Autenticación:** `Authorization: Bearer <token>` (OIDC Keycloak `clinica-santa-lucia` o `POST /api/v1/auth/dev-token` únicamente en `development`/`test`).
- **Cabeceras clave:**
  - `Idempotency-Key` *(obligatoria en `POST /api/v1/withdrawals`)*
  - `X-Correlation-Id` *(propagada en logs JSON y respuestas)*
- **Formato de error estándar:**
  ```json
  {
    "error": {
      "code": "INSUFFICIENT_STOCK",
      "message": "Descripción legible del error",
      "traceId": "...",
      "timestamp": "2026-12-24T15:00:00.000Z"
    }
  }
  ```

### Grupos de Endpoints
| Grupo | Rutas principales | Consumidores |
|---|---|---|
| **Health** | `GET /health/live`, `GET /health/ready` | Docker, CI, Monitoreo |
| **Identidad & Config** | `GET /auth/me`, `GET/POST /branches`, `GET/POST /cabinets`, `GET/POST /users`, `GET/PATCH /settings/:key` | Web 2B, Móvil 2B |
| **CRM 360°** | `GET/POST /crm/patients`, `GET /crm/patients/:id/360`, `/crm/opportunities`, `/crm/encounters`, `/crm/alerts` | Web 2B, Móvil 2B |
| **ERP FEFO** | `/erp/products`, `/erp/batches`, `GET /erp/batches/fefo-suggestion`, `/erp/movements`, `/erp/wastage` | Web 2B, Móvil 2B |
| **Retiros (Custodia)** | `POST /withdrawals`, `PATCH /withdrawals/:id/link-encounter`, `POST /withdrawals/:id/close`, `POST /withdrawals/:id/reject` | Web 2B, Móvil 2B, IoT |
| **Facturación** | `POST /billing/invoices/from-withdrawal/:id`, `GET /billing/invoices`, `GET /billing/compensations` | Web 2B, Facturación |
| **SCM** | `/scm/suppliers`, `/scm/purchase-orders`, `POST /:id/submit`, `POST /:id/receive`, `GET /scm/replenishment-alerts` | Web 2B, Farmacia |
| **Workflow SoD** | `GET /workflow/approvals`, `POST /:id/approve`, `POST /:id/reject`, `POST /workflow/approvals/escalate-overdue` | Web 2B, Móvil 2B, n8n F2 |
| **Documentos** | `POST /documents`, `GET /documents`, `GET /documents/:id/download-url` | Web 2B, Auditoría |
| **Auditoría** | `GET /audit/logs`, `GET /audit/logs/:id` | Auditoría, Gerencia |
| **IoT & SSE** | `GET /iot/stream?sede=...`, `POST /iot/commands/lock`, `GET /iot/devices`, `GET /iot/telemetry`, `GET /iot/alerts`, `POST /iot/events/temperature`, `POST /iot/events/offline` | Equipo 1, Web 2B |
| **Analítica (10 KPI)** | `GET /analytics/kpis`, `GET /analytics/drilldown?level=branch\|cabinet\|lot`, `GET /analytics/forecast`, `GET /analytics/reports/weekly-shrinkage.pdf` | Equipo 3A, Web 2B, n8n F6 |
| **Asistente IA** | `POST /ai/ask`, `GET /ai/logs` | Web 2B, Equipo 3A |

---

## 2. Eventos RabbitMQ (Exchange `sig.events` · DLX `sig.events.dlx`)

| Routing Key | `eventType` | Productor | Consumidores |
|---|---|---|---|
| `withdrawal.without_encounter` | `WithdrawalWithoutEncounter` | Backend (2A · R1) | n8n (3B · F1), Workflow |
| `erp.batch.blocked_expired` | `BatchBlockedExpired` | Backend (2A · R2) | Auditoría, n8n |
| `workflow.approval.escalation_due` | `ApprovalEscalationDue` | Backend (2A) | n8n (3B · F2) |
| `billing.failed` | `BillingFailed` | Backend (2A) | Compensación, Auditoría, n8n |
| `iot.cabinet.command` | `IotCabinetLockCommand` | Backend (2A) | Equipo 1 → MQTT `cmd/bloqueo` |
| `iot.temperature.out_of_range` | `TemperatureOutOfRange` | Equipo 1 (R3) | Backend (2A: cuarentena ERP + alerta SCM), n8n F4 |
| `iot.device.offline` | `DeviceOffline` | Equipo 1 (R4) | Backend (2A: modo contingencia), Web SSE, n8n F5 |

---

## 3. Tópicos MQTT 5.0 (Dueño: Equipo 1 · EMQX 5.8)

Convención oficial: `clinic/csl/<sede>/<gab>/<dispositivo>/<tipo>` (`sede-norte`, `sede-sur`; `gab-01`, `gab-02`).

- `clinic/csl/<sede>/<gab>/rfid-01/evento` (QoS 1)
- `clinic/csl/<sede>/<gab>/sensor-01/temp` (QoS 0)
- `clinic/csl/<sede>/<gab>/sensor-01/puerta` (QoS 1)
- `clinic/csl/<sede>/<gab>/sensor-01/status` (QoS 0 cada 60 s + LWT QoS 1 retained)
- `clinic/csl/<sede>/<gab>/cmd/bloqueo` (Backend → Dispositivo, QoS 1)
