# Guía Completa del Backend SIG para Frontend (Web, Móvil e IAs)

> **Para el desarrollador Frontend (Equipo 2B) y cualquier IA que construya la interfaz Web (Next.js 16) o Móvil (Expo SDK 57):**
> Este documento contiene **todo lo que necesitas saber** sobre la API `/api/v1` sin tener que leer el código del backend.
>
> **Archivos clave complementarios:**
> - Especificación OpenAPI 3.1 completa: [`docs/api/openapi.json`](openapi.json)
> - Tipos TypeScript exactos listos para importar: [`docs/api/api-types.ts`](api-types.ts) (también copiado en `frontend/web/src/lib/api-types.ts`)
> - Frontend Web base ya conectado para que lo modifiques a tu gusto: [`frontend/web/`](../../frontend/web/)
> - Swagger interactivo en vivo (con backend corriendo): `http://localhost:3001/api/docs`

---

## 1. Cómo levantar el Backend en local (5 minutos)

### Requisitos
- **Node.js 24 LTS** (`node -v`) y **Docker Desktop** (abierto en verde).

### Pasos desde la raíz del repositorio (`Cl-nica/`)
```powershell
# 1. Copiar variables de entorno (solo la primera vez)
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env

# 2. Levantar PostgreSQL 18, Redis, RabbitMQ, EMQX, MinIO y OpenTelemetry
docker compose -f infra/docker/docker-compose.yml up -d postgres redis rabbitmq minio emqx otel-collector
# (Opcional: si quieres probar SSO real con Keycloak, agrega "keycloak" al final)

# 3. Instalar dependencias del backend, generar Prisma, crear tablas/vistas y semillas
cd backend
npm install
npx prisma generate
npx prisma db push
Get-Content prisma\sql\constraints_and_views.sql -Raw | docker exec -i sig-postgres psql -U sig_admin -d sig_clinica -v ON_ERROR_STOP=1
npm run prisma:seed

# 4. Iniciar la API
npm run start:dev
```

- **Base URL API:** `http://localhost:3001/api/v1`
- **Swagger UI:** `http://localhost:3001/api/docs`
- **CORS habilitado por defecto para:** `http://localhost:3000` (Next.js Web), `http://localhost:8081` y `http://localhost:19006` (Expo). Si usas otro puerto/IP en móvil físico, agrégalo en `CORS_ORIGINS` dentro de `backend/.env`.

---

## 2. Reglas de Oro del Backend (¡LEER ANTES DE GENERAR FRONTEND!)

1. **Validación estricta (`forbidNonWhitelisted: true`)**: NestJS rechaza con **`400 VALIDATION_ERROR`** cualquier propiedad extra en el body JSON que no exista en el DTO. Envía **exactamente** los campos documentados abajo (o definidos en `api-types.ts`).
2. **Todos los endpoints son privados por defecto**, excepto:
   - `GET /api/v1/health/live`
   - `GET /api/v1/health/ready`
   - `POST /api/v1/auth/dev-token` *(solo en `development`/`test`)*
3. **Aislamiento estricto por sede (`branchId`)**:
   - Si el usuario NO tiene `isGlobalScope: true` (`GERENCIA`, `AUDITORIA`, `ADMIN_TI`), solo puede ver/modificar recursos de sus `branchIds`.
   - Pedir explícitamente un `?branchId=<otra-sede>` o crear un recurso en una sede no asignada devuelve **`403 BRANCH_ACCESS_DENIED`** (y queda grabado en `audit_logs`).
4. **Cabecera obligatoria en retiros**: `POST /api/v1/withdrawals` exige siempre `Idempotency-Key` (mínimo 6 caracteres, p. ej. `crypto.randomUUID()`). Reenviar la misma clave con el mismo payload devuelve la respuesta original con `idempotentReplay: true` sin descontar stock dos veces. Reenviar la misma clave con payload diferente devuelve **`409 IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD`**.
5. **Segregación de Funciones (SoD)**: Nadie puede aprobar/rechazar una solicitud que él mismo creó (`requestedById === currentUser.id` → **`403 SEGREGATION_OF_DUTIES_VIOLATION`**).
6. **Campos numéricos decimales (`Decimal`)**: Prisma serializa montos (`unitCostUsd`, `unitPriceUsd`, `totalUsd`, `tempMinC`, `mapePct`, etc.) como **strings numéricos** (ej. `"24.00"`) en respuestas JSON para preservar precisión. Conviértelos con `Number(...)` en la UI si vas a graficar o sumar.
7. **Documentos en MinIO (`POST /api/v1/documents`)**: Enviar `contentBase64` como **Base64 puro** (sin el prefijo `data:application/pdf;base64,`). Tamaño máximo: `10 MB`. MIME permitidos: `application/pdf`, `image/png`, `image/jpeg`, `text/csv`, `application/json`.
8. **Headers de trazabilidad**: Todas las respuestas devuelven `X-Correlation-Id` y `X-Trace-Id`. Puedes mostrar `traceId` en mensajes de error para soporte/auditoría.

---

## 3. Autenticación y Usuarios Semilla

### Opción A — Desarrollo rápido (`POST /api/v1/auth/dev-token`)
En desarrollo (`AUTH_MODE=hybrid`), puedes autenticar cualquier usuario semilla con un simple `POST`:
```http
POST http://localhost:3001/api/v1/auth/dev-token
Content-Type: application/json

{ "email": "enfermeria.norte@clinicasantalucia.ec" }
```
Respuesta `201`:
```json
{
  "accessToken": "<jwt-token-emitido>",
  "tokenType": "Bearer",
  "expiresIn": 28800,
  "user": {
    "id": "...",
    "email": "enfermeria.norte@clinicasantalucia.ec",
    "fullName": "Lic. Lucía Paredes",
    "role": "ENFERMERIA",
    "isGlobalScope": false,
    "branches": [{ "id": "...", "code": "sede-norte", "name": "Clínica Santa Lucía — Sede Norte" }]
  }
}
```
Usa `Authorization: Bearer <accessToken>` en todas las peticiones siguientes.

### Opción B — SSO OIDC real con Keycloak (`http://localhost:8080`)
- **Realm:** `clinica-santa-lucia`
- **Issuer:** `http://localhost:8080/realms/clinica-santa-lucia`
- **Clientes preconfigurados:** `sig-web` (público, redirect `http://localhost:3000/*`), `sig-mobile` (público, `sigclinica://*`, `exp://*`), `sig-backend`.
- El backend valida automáticamente tokens RS256 emitidos por Keycloak contra `KEYCLOAK_JWKS_URI`.

### Usuarios semilla disponibles (contraseña Keycloak dev: `Clinica2026!`)

| Email | Rol (`RoleCode`) | Alcance (`isGlobalScope`) | Qué puede hacer en la UI |
|---|---|---|---|
| `medico.norte@clinicasantalucia.ec` | `MEDICO` | `sede-norte` | Pacientes, historial 360°, abrir/cerrar expedientes, oportunidades, crear/cerrar retiros, IA limitada a su sede (FEFO/retiros). |
| `enfermeria.norte@clinicasantalucia.ec` | `ENFERMERIA` | `sede-norte` | Crear/vincular/cerrar retiros, consultar FEFO, pacientes/expedientes, ver aprobaciones, IA limitada (FEFO/retiros). **Sin** KPIs, facturación ni auditoría. |
| `farmacia.norte@clinicasantalucia.ec` | `FARMACIA` | `sede-norte` | Gestión completa ERP/FEFO, lotes, solicitar mermas, SCM (proveedores, OC, recepción), aprobar R1 (de otros), bloquear gabinete, KPIs y alertas IoT de su sede. |
| `farmacia.sur@clinicasantalucia.ec` | `FARMACIA` | `sede-sur` | Igual que Farmacia pero aislado a `sede-sur` (útil para probar `403` entre sedes). |
| `facturacion.norte@clinicasantalucia.ec` | `FACTURACION` | `sede-norte` | Ver retiros cerrados, emitir facturas simuladas, ver compensaciones `BillingFailed`, KPIs de conciliación de su sede. |
| `gerencia@clinicasantalucia.ec` | `GERENCIA` | **Global** (Norte + Sur) | Centro Gerencial (10 KPIs, drill-down, forecast, PDF semanal), Asistente IA completo, aprobar mermas/OC/escalamientos, ver auditoría, editar `settings`. **No** crea retiros operativos. |
| `auditoria@clinicasantalucia.ec` | `AUDITORIA` | **Global** (solo lectura) | Lectura global de auditoría, evidencias MinIO, CRM 360°, ERP, SCM, retiros, KPIs e IA. **Cero permisos de escritura (todo POST/PATCH devuelve 403).** |
| `admin.ti@clinicasantalucia.ec` | `ADMIN_TI` | **Global** | Administrar sedes, gabinetes, usuarios, `settings`, dispositivos IoT, ver auditoría y logs IA. **No** factura ni crea retiros. |

---

## 4. Formato de Errores y Guía de Manejo en UI

Todos los errores del backend siguen exactamente esta estructura:
```json
{
  "error": {
    "code": "INSUFFICIENT_STOCK",
    "message": "Stock insuficiente en lote LOT-FEN-2026-LOAD10 (disponible: 0, solicitado: 1).",
    "details": [],
    "traceId": "96fb09f9-979a-4bad-b3e6-a71f2daf80a7",
    "timestamp": "2026-12-28T14:00:00.000Z"
  }
}
```

| HTTP | `error.code` | Cuándo ocurre | Qué debe mostrar el Frontend |
|---|---|---|---|
| `400` | `VALIDATION_ERROR` | Faltan campos obligatorios o se enviaron propiedades extra no permitidas | Mostrar lista `error.details` bajo los campos del formulario. |
| `400` | `MISSING_IDEMPOTENCY_KEY` | Faltó header `Idempotency-Key` en `POST /withdrawals` | Error técnico de cliente: asegurar envío de UUID. |
| `401` | `MISSING_TOKEN` / `INVALID_TOKEN` | Token expirado o ausente | Redirigir a pantalla de Login / refrescar sesión OIDC. |
| `403` | `ROLE_FORBIDDEN` | Rol sin permiso para ese endpoint | Ocultar acción en menú según rol; si llega, mostrar alerta "Sin permisos". |
| `403` | `BRANCH_ACCESS_DENIED` | Intento de consultar/editar otra sede | Mostrar alerta de aislamiento por sede. |
| `403` | `SEGREGATION_OF_DUTIES_VIOLATION` | Usuario intenta aprobar su propia solicitud | Explicar regla SoD: "Otro usuario autorizado debe aprobar esta solicitud". |
| `403` | `AI_RBAC_SCOPE_DENIED` | Pregunta IA pide métricas o sede no autorizadas | Mostrar bloqueo de seguridad en la burbuja del chat IA. |
| `403` | `AI_PROMPT_INJECTION_BLOCKED` | Detectado intento de *prompt injection* o SQL | Mostrar aviso de política de seguridad IA. |
| `404` | `RECORD_NOT_FOUND` | Recurso inexistente | Estado vacío / volver al listado. |
| `409` | `INSUFFICIENT_STOCK` | Stock agotado (o colisión concurrente `FOR UPDATE`) | Recargar lotes FEFO y sugerir otro lote disponible. |
| `409` | `CABINET_LOCKED` | Gabinete bloqueado remotamente | Mostrar banner rojo "Gabinete bloqueado por farmacia/TI". |
| `409` | `IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD` | Reutilización de clave idempotente con body distinto | Generar nueva `Idempotency-Key` para la nueva operación. |
| `409` | `INVALID_STATE_TRANSITION` | Transición de estado inválida en retiro/OC/aprobación | Recargar estado actual del registro. |
| `422` | `BATCH_EXPIRED` / `BATCH_IN_QUARANTINE` | **Regla R2:** lote vencido o en cuarentena | Bloquear dispensación y mostrar botón "Usar lote sugerido FEFO". |
| `422` | `ENCOUNTER_NOT_ACTIVE` | Expediente cerrado o cancelado | Pedir seleccionar un expediente `ACTIVO`. |
| `429` | `ThrottlerException` | Excedido rate limit (`120 req/min`) | Mostrar mensaje "Demasiadas peticiones, espera unos segundos". |
| `503` | `BILLING_FAILED_COMPENSATED` | Falló facturación y se ejecutó compensación automática | Mostrar aviso: "Cobro fallido; el retiro pasó a `PENDIENTE_CONCILIACION` y puede re-facturarse". |
| `503` | `DOCUMENT_STORAGE_UNAVAILABLE` | MinIO temporalmente caído (degradación controlada) | Permitir seguir operando y reintentar adjunto más tarde. |

---

## 5. Catálogo Completo de Endpoints (`/api/v1`)

### 5.1 Health (`@Public`)
| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/health/live` | Liveness del proceso NestJS (`200`). |
| `GET` | `/health/ready` | Estado real de `postgres`, `redis`, `rabbitmq`, `emqx`, `minio` con latencia en ms (`200` si `ok`/`degraded`, `503` si `postgres` está `down`). |

### 5.2 Identity, Sedes, Gabinetes, Usuarios y Parámetros
| Método | Ruta | Roles permitidos | Query / Body / Respuesta |
|---|---|---|---|
| `POST` | `/auth/dev-token` | **Público (solo dev/test)** | Body: `{ email }` → `{ accessToken, tokenType, expiresIn, user }`. |
| `GET` | `/auth/me` | Todos autenticados | Devuelve `{ data: { id, oidcSub, email, fullName, role, isGlobalScope, branchIds, branchCodes } }`. |
| `GET` | `/branches` | Todos autenticados | Lista sedes autorizadas con sus `cabinets[]`. |
| `POST` | `/branches` | `ADMIN_TI` | Body: `{ code, name, address? }`. |
| `GET` | `/cabinets` | Todos autenticados | Query: `?branchId=`. Lista gabinetes de sedes autorizadas. |
| `POST` | `/cabinets` | `ADMIN_TI` | Body: `{ branchId, code, name, location?, tempMinC?, tempMaxC? }`. |
| `PATCH` | `/cabinets/:id/status` | `ADMIN_TI`, `FARMACIA` | Body: `{ status: 'ONLINE'\|'OFFLINE'\|'LOCKED'\|'MAINTENANCE' }`. |
| `GET` | `/users` | `ADMIN_TI`, `GERENCIA`, `AUDITORIA` | Lista usuarios con rol y sedes asignadas. |
| `POST` | `/users` | `ADMIN_TI` | Body: `{ oidcSub, email, fullName, role, isGlobalScope?, branchIds[] }`. |
| `GET` | `/settings` | `ADMIN_TI`, `GERENCIA`, `FARMACIA`, `AUDITORIA` | Parámetros de negocio (`EXPIRY_WARNING_DAYS`, `TEMP_MIN_C`, `TEMP_MAX_C`, `APPROVAL_ESCALATION_MINUTES`, etc.). |
| `PATCH` | `/settings/:key` | `ADMIN_TI`, `GERENCIA` | Body: `{ value, description? }`. Cambia reglas en caliente sin redesplegar (ideal para cambio sorpresivo de defensa). |

### 5.3 CRM 360° (`/crm`)
| Método | Ruta | Roles permitidos | Query / Body / Notas |
|---|---|---|---|
| `GET` | `/crm/patients` | `MEDICO`, `ENFERMERIA`, `FARMACIA`, `FACTURACION`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=&segment=`. Incluye `_count` de encuentros, oportunidades y alertas. |
| `POST` | `/crm/patients` | `MEDICO`, `ENFERMERIA`, `ADMIN_TI` | Body: `{ branchId, documentNumber, fullName, email?, phone?, birthDate?, segment?, allergies?, notes? }`. |
| `GET` | `/crm/patients/:id/360` | `MEDICO`, `ENFERMERIA`, `GERENCIA`, `AUDITORIA` | Ficha unificada: paciente + `opportunities[]` + `encounters[]` (con `withdrawals[]`) + `alerts[]` + `invoices[]` + `summary360`. |
| `GET` | `/crm/opportunities` | `MEDICO`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. Pipeline de tratamientos de alto costo. |
| `POST` | `/crm/opportunities` | `MEDICO`, `GERENCIA` | Body: `{ branchId, patientId, title, stage?, estimatedCostUsd?, assignedDoctorId?, expectedDate?, notes? }`. |
| `PATCH` | `/crm/opportunities/:id/stage` | `MEDICO`, `GERENCIA` | Body: `{ stage, notes? }`. |
| `GET` | `/crm/encounters` | `MEDICO`, `ENFERMERIA`, `FARMACIA`, `FACTURACION`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=&status=ACTIVO\|CERRADO\|CANCELADO`. **Usar `?status=ACTIVO` en el selector de retiros.** |
| `POST` | `/crm/encounters` | `MEDICO` | Body: `{ branchId, patientId, code, procedureName, attendingDoctorId?, notes? }`. |
| `PATCH` | `/crm/encounters/:id/close` | `MEDICO` | Cierra expediente (`status = CERRADO`). |
| `GET` | `/crm/alerts` | `MEDICO`, `ENFERMERIA`, `FARMACIA`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. |
| `POST` | `/crm/alerts` | `MEDICO`, `ENFERMERIA` | Body: `{ branchId, patientId, severity, category, message }`. |

### 5.4 ERP & FEFO (`/erp`)
| Método | Ruta | Roles permitidos | Query / Body / Notas |
|---|---|---|---|
| `GET` | `/erp/products` | Todos autenticados | Catálogo de medicamentos e insumos activos. |
| `POST` | `/erp/products` | `FARMACIA`, `ADMIN_TI` | Body: `{ sku, name, category, unitOfMeasure, isControlled?, requiresColdChain?, tempMinC?, tempMaxC?, unitCostUsd, unitPriceUsd, minStockThreshold?, reorderQuantity? }`. |
| `GET` | `/erp/batches` | Todos autenticados | Query: `?branchId=&status=`. Ordenado FEFO (`expiresAt ASC`). Incluye campo calculado `expiringSoon: boolean` y `warningWindowDays`. |
| `POST` | `/erp/batches` | `FARMACIA` | Body: `{ branchId, cabinetId, productId, batchNumber, expiresAt, quantityInitial, unitCostUsd }`. Rechaza fechas vencidas (`400`). |
| `GET` | `/erp/batches/fefo-suggestion` | `ENFERMERIA`, `FARMACIA`, `MEDICO` | Query obligatoria: `?productId=...&branchId=...&qty=1`. Devuelve `{ allocations[], totalAllocated, shortfall, recommendedPrimaryBatchId }`. |
| `GET` | `/erp/movements` | `FARMACIA`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=&batchId=`. Últimos 100 movimientos del libro mayor. |
| `GET` | `/erp/wastage` | `FARMACIA`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. Listado de mermas y su estado de aprobación. |
| `POST` | `/erp/wastage` | `FARMACIA` | Body: `{ batchId, quantity, cause, notes? }`. Crea automáticamente `ApprovalRequest(WASTAGE_APPROVAL)` asignada a `GERENCIA` con SoD. |

### 5.5 Withdrawals — Custodia de Retiros (`/withdrawals`)
Máquina de estados oficial: `PENDIENTE_EXPEDIENTE → VINCULADO → CERRADO → FACTURADO` *(con desvío `CERRADO → PENDIENTE_CONCILIACION → FACTURADO` si falla cobro, o `RECHAZADO` desde estados abiertos)*.

| Método | Ruta | Roles permitidos | Headers / Query / Body / Notas |
|---|---|---|---|
| `GET` | `/withdrawals` | `MEDICO`, `ENFERMERIA`, `FARMACIA`, `FACTURACION`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=&status=`. Últimos 100 retiros con ítems y expediente. |
| `GET` | `/withdrawals/:id` | Igual arriba | Detalle completo con `items`, `encounter`, `invoices` y `compensations`. |
| `POST` | `/withdrawals` | `ENFERMERIA`, `MEDICO`, `FARMACIA` | **Header obligatorio:** `Idempotency-Key`. Body: `{ branchId, cabinetId, encounterId?, specialistId?, origin?, notes?, items: [{ batchId, quantity }] }`. Omitir `encounterId` dispara **Regla R1** (`PENDIENTE_EXPEDIENTE` + aprobación). Lote vencido/cuarentena dispara **Regla R2** (`422`). |
| `PATCH` | `/withdrawals/:id/link-encounter` | `ENFERMERIA`, `MEDICO`, `FARMACIA` | Body: `{ encounterId }`. Pasa de `PENDIENTE_EXPEDIENTE` a `VINCULADO`. |
| `POST` | `/withdrawals/:id/close` | `ENFERMERIA`, `FARMACIA`, `MEDICO` | Body: `{ usages?: [{ withdrawalItemId, quantityUsed }], notes? }`. Devuelve automáticamente unidades no usadas (`quantityRequested - quantityUsed`) al inventario y pasa a `CERRADO`. |
| `POST` | `/withdrawals/:id/reject` | `FARMACIA`, `GERENCIA` | Body: `{ reason }`. Pasa a `RECHAZADO` y reintegra todo el stock al lote. |

### 5.6 Billing — Facturación Simulada y Compensación (`/billing`)
| Método | Ruta | Roles permitidos | Body / Notas |
|---|---|---|---|
| `GET` | `/billing/invoices` | `FACTURACION`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. Lista facturas con sus `items`. |
| `GET` | `/billing/compensations` | `FACTURACION`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. Historial de compensaciones `BillingFailed`. |
| `POST` | `/billing/invoices/from-withdrawal/:withdrawalId` | `FACTURACION` | Body: `{ taxRate?: 0, simulateFailure?: false }`. Cobra únicamente `quantityUsed * unitPriceUsd`. Con `simulateFailure: true` (dev/test) ejecuta compensación revirtiendo retiro a `PENDIENTE_CONCILIACION` y devuelve `503`. |

### 5.7 SCM — Abastecimiento (`/scm`)
| Método | Ruta | Roles permitidos | Body / Notas |
|---|---|---|---|
| `GET` | `/scm/suppliers` | `FARMACIA`, `GERENCIA`, `AUDITORIA`, `ADMIN_TI` | Lista proveedores activos. |
| `POST` | `/scm/suppliers` | `FARMACIA`, `GERENCIA`, `ADMIN_TI` | Body: `{ code, name, taxId, contactEmail, contactPhone?, leadTimeDays? }`. |
| `GET` | `/scm/purchase-orders` | `FARMACIA`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. Incluye ítems y recepciones. |
| `POST` | `/scm/purchase-orders` | `FARMACIA` | Body: `{ branchId, supplierId, expectedDelivery?, notes?, replenishmentAlertId?, items: [{ productId, quantityOrdered, unitCostUsd }] }`. Crea OC en `BORRADOR`. |
| `POST` | `/scm/purchase-orders/:id/submit` | `FARMACIA` | Pasa OC a `PENDIENTE_APROBACION` y crea `ApprovalRequest` para `GERENCIA`. |
| `POST` | `/scm/purchase-orders/:id/receive` | `FARMACIA` | Body: `{ arrivalTempC?, notes?, items: [{ purchaseOrderItemId, cabinetId, batchNumber, expiresAt, quantityReceived }] }`. Crea lotes FEFO automáticamente (en `CUARENTENA` si la temperatura de llegada de cadena de frío está fuera de rango) y resuelve alertas de reposición abiertas. |
| `GET` | `/scm/replenishment-alerts` | `FARMACIA`, `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. Muestra alertas disparadas por `STOCK_MINIMO` o `CUARENTENA_IOT`. |

### 5.8 Workflow — Aprobaciones con SoD (`/workflow`)
| Método | Ruta | Roles permitidos | Body / Notas |
|---|---|---|---|
| `GET` | `/workflow/approvals` | `FARMACIA`, `GERENCIA`, `AUDITORIA`, `ENFERMERIA`, `MEDICO` | Query: `?branchId=&status=`. Incluye historial completo `history[]`. |
| `POST` | `/workflow/approvals/:id/approve` | `FARMACIA`, `GERENCIA` | Body: `{ notes? }`. Valida SoD y rol permitido según tipo (`WASTAGE_APPROVAL` y `PURCHASE_ORDER_APPROVAL` solo `GERENCIA`). Aplica automáticamente merma o aprueba OC. |
| `POST` | `/workflow/approvals/:id/reject` | `FARMACIA`, `GERENCIA` | Body: `{ notes? }`. Si rechaza R1, devuelve stock automáticamente. |
| `POST` | `/workflow/approvals/escalate-overdue` | `GERENCIA`, `ADMIN_TI` | Escala manualmente solicitudes con `escalateAt <= NOW()` a `GERENCIA` (emite `ApprovalEscalationDue` para n8n F2). |

### 5.9 Documents — MinIO S3 + SHA-256 (`/documents`)
| Método | Ruta | Roles permitidos | Query / Body / Notas |
|---|---|---|---|
| `POST` | `/documents` | `MEDICO`, `ENFERMERIA`, `FARMACIA`, `FACTURACION`, `GERENCIA` | Body: `{ branchId, entityType, entityId, fileName, mimeType, contentBase64 }`. Devuelve metadatos + `sha256`. |
| `GET` | `/documents` | `MEDICO`, `ENFERMERIA`, `FARMACIA`, `FACTURACION`, `GERENCIA`, `AUDITORIA` | Query: `?entityType=&entityId=&branchId=`. |
| `GET` | `/documents/:id/download-url` | Igual arriba | Devuelve `{ downloadUrl, expiresInSeconds: 300, sha256, fileName, mimeType }`. |

### 5.10 Audit (`/audit`)
| Método | Ruta | Roles permitidos | Query / Notas |
|---|---|---|---|
| `GET` | `/audit/logs` | `AUDITORIA`, `GERENCIA`, `ADMIN_TI` | Query: `?branchId=&actorId=&resourceType=&traceId=&from=&to=&page=1&perPage=25`. Devuelve `{ data: [], meta: { total, page, perPage, totalPages } }`. |
| `GET` | `/audit/logs/:id` | `AUDITORIA`, `GERENCIA`, `ADMIN_TI` | Detalle completo incluyendo `beforeState`/`afterState`. |

### 5.11 IoT y Tiempo Real SSE (`/iot`)
| Método | Ruta | Roles permitidos | Query / Body / Notas |
|---|---|---|---|
| `GET` | `/iot/devices` | Todos autenticados | Query: `?branchId=`. Lista sensores y gabinetes asociados. |
| `GET` | `/iot/telemetry` | Todos autenticados | Query: `?branchId=&deviceId=`. Últimas 100 lecturas históricas. |
| `GET` | `/iot/alerts` | Todos autenticados | Query: `?branchId=`. Últimas 100 alertas R3/R4 con `latencyMs`. |
| `POST` | `/iot/commands/lock` | `FARMACIA`, `GERENCIA`, `ADMIN_TI` | Body: `{ cabinetId, accion: 'bloquear'\|'desbloquear', motivo }`. Publica comando QoS 1 hacia `clinic/csl/<sede>/<gab>/cmd/bloqueo`. |
| `POST` | `/iot/events/temperature` | `ADMIN_TI`, `FARMACIA`, `GERENCIA` | Body: `{ msgId, deviceId, valorC, humedadPct?, ts }`. Deduplica por `msgId`; fuera de rango dispara **R3** (cuarentena ERP + alerta SCM + SSE). |
| `POST` | `/iot/events/offline` | `ADMIN_TI`, `FARMACIA`, `GERENCIA` | Body: `{ msgId, deviceId, reason?, ts }`. Dispara **R4** (gabinete `OFFLINE` modo contingencia manual + SSE). |
| `GET (SSE)` | `/iot/stream` | Todos autenticados | Query: `?sede=<branchId>&access_token=<jwt>`. Stream SSE en vivo de `TemperatureOutOfRange` y `DeviceOffline`. |

### 5.12 Analytics & BI — 10 KPIs (`/analytics`)
| Método | Ruta | Roles permitidos | Query / Respuesta |
|---|---|---|---|
| `GET` | `/analytics/kpis` | `GERENCIA`, `AUDITORIA`, `FARMACIA`, `FACTURACION` | Query: `?branchId=`. Devuelve los **10 KPIs** (`kpi01_merma_vencimiento` a `kpi10_iot_latencia_disponibilidad`). |
| `GET` | `/analytics/drilldown` | `GERENCIA`, `AUDITORIA`, `FARMACIA` | Query: `?level=branch\|cabinet\|lot&branchId=&cabinetId=`. Devuelve `{ level, nextLevel, data[] }`. |
| `GET` | `/analytics/forecast` | `GERENCIA`, `FARMACIA`, `AUDITORIA` | Query: `?branchId=`. Devuelve `{ avgMapePct, acceptableThresholdMapePct: 15, forecasts[] }`. |
| `GET` | `/analytics/reports/weekly-shrinkage.pdf` | `GERENCIA`, `AUDITORIA` | Query: `?branchId=`. Retorna binario `application/pdf` listo para descargar o previsualizar. |

### 5.13 Asistente Gerencial con IA (`/ai`)
| Método | Ruta | Roles permitidos | Body / Respuesta |
|---|---|---|---|
| `POST` | `/ai/ask` | Todos autenticados *(RBAC aplicado por consulta)* | Body: `{ question, branchId? }`. Devuelve `{ queryId, answer, provider, model, degraded, branchScope, citations[], verifiedData }`. Bloquea con `403` consultas fuera de rol/sede o *prompt injection*. |
| `GET` | `/ai/logs` | `GERENCIA`, `AUDITORIA`, `ADMIN_TI` | Historial auditado de preguntas, herramientas ejecutadas y bloqueos. |

---

## 6. Cómo conectar SSE en Web y Móvil

### Web (Next.js 16 / React 19)
```ts
const url = `${process.env.NEXT_PUBLIC_API_URL}/iot/stream?access_token=${encodeURIComponent(token)}`;
const es = new EventSource(url);

const onAlert = (event: MessageEvent) => {
  const alert = JSON.parse(event.data);
  // { branchId, branchCode, eventType, severity, message, data, timestamp }
  console.log('Alerta IoT en vivo:', alert);
};

es.addEventListener('TemperatureOutOfRange', onAlert);
es.addEventListener('DeviceOffline', onAlert);
// Al desmontar componente: es.close();
```
> **Por qué `?access_token=`:** `EventSource` nativo del navegador no permite enviar la cabecera `Authorization: Bearer`. Nuestro `OidcAuthGuard` soporta ambos (`Authorization` para REST y `?access_token=` para SSE). En React Native/Expo puedes usar `react-native-sse` enviando `Authorization: Bearer <token>` directamente en `headers`.

---

## 7. Checklist de Pantallas Recomendadas para Equipo 2B (Web + Móvil)

1. **Login + Selector de Sede:** Botón OIDC Keycloak + selector rápido de usuarios semilla en `NODE_ENV=development`.
2. **Operación de Retiros (Web + Móvil):** Lector/simulador RFID → consulta `GET /erp/batches/fefo-suggestion` → formulario de retiro con `Idempotency-Key` automático → manejo visual de R1 (`PENDIENTE_EXPEDIENTE`) y R2 (`422` sugiriendo lote FEFO) → cierre con cantidad usada real.
3. **CRM 360°:** Buscador de pacientes, creación de expedientes activos (`MEDICO`), pipeline de oportunidades y ficha 360° (`/crm/patients/:id/360`).
4. **Inventario FEFO y Mermas:** Tabla de lotes resaltando `expiringSoon` / `CUARENTENA` / `VENCIDO`, ingreso de lotes y solicitud de merma (adjuntando evidencia con `POST /documents`).
5. **Facturación:** Bandeja de retiros `CERRADO` y `PENDIENTE_CONCILIACION`, emisión de factura y vista de compensaciones (`/billing/compensations`).
6. **SCM:** Proveedores, creación/envío de OC, pantalla de recepción con campo de temperatura de llegada (`arrivalTempC`) y bandeja de alertas `CUARENTENA_IOT` / `STOCK_MINIMO`.
7. **Aprobaciones (Web + Móvil):** Bandeja de pendientes/escaladas mostrando badge de SoD si `requestedBy.id === currentUser.id`.
8. **Monitor IoT en Vivo:** Tarjetas de gabinetes/sensores, feed SSE en tiempo real y botón `Bloquear/Desbloquear` (`POST /iot/commands/lock`).
9. **Centro Gerencial (BI + IA + Auditoría):** Tarjetas de los 10 KPIs, 3 gráficos con drill-down (`branch → cabinet → lot`), pronóstico MAPE, chat del Asistente IA mostrando citas `citations[].sourceView` y tabla de auditoría con `traceId`.

---

## 8. Prompt Corto para darle a tu IA de Frontend

Si vas a usar una IA para diseñar o mejorar `frontend/web/` o construir `frontend/mobile/`, dale esta instrucción:

> *"Lee primero `docs/api/BACKEND_GUIA_FRONTEND.md`, `docs/api/api-types.ts` y `docs/api/openapi.json`. Usa `frontend/web/` como base funcional ya conectada a `http://localhost:3001/api/v1`. Respeta estrictamente los nombres de campos de los DTOs (el backend tiene `forbidNonWhitelisted: true`), envía `Idempotency-Key` en `POST /withdrawals`, maneja los errores `403`, `409`, `422` y `503` según la tabla de errores, y adapta menús/acciones al rol autenticado (`MEDICO`, `ENFERMERIA`, `FARMACIA`, `FACTURACION`, `GERENCIA`, `AUDITORIA`, `ADMIN_TI`)."*
