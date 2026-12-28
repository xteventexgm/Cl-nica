# Frontend Web — SIG Clínica Santa Lucía (Base Funcional y Consola de Pruebas)

Aplicación web en **React 19.2 + Next.js 16 + TypeScript + Tailwind CSS** conectada directamente a `/api/v1` del backend.
Sirve tanto para **probar de inmediato toda la funcionalidad del backend** como de **base modificable para el Equipo 2B**.

> **Documentación completa del Backend (para ti o para tu IA):**
> - Guía completa de endpoints, roles, errores y flujos: [`docs/api/BACKEND_GUIA_FRONTEND.md`](../../docs/api/BACKEND_GUIA_FRONTEND.md)
> - Tipos TypeScript exactos del backend: [`src/lib/api-types.ts`](src/lib/api-types.ts) (espejo de `docs/api/api-types.ts`)
> - OpenAPI 3.1: [`docs/api/openapi.json`](../../docs/api/openapi.json)

## Ejecución local
1. Asegúrate de tener corriendo los servicios Docker y el backend en `http://localhost:3001`:
   ```powershell
   cd backend
   npm run start:dev
   ```
2. En otra terminal, levanta el frontend web:
   ```powershell
   cd frontend/web
   npm install
   npm run dev
   ```
3. Abre `http://localhost:3000`.

## Qué puedes probar desde la consola
- **Selector rápido de rol (8 usuarios semilla):** `ENFERMERIA`, `FARMACIA` (Norte y Sur), `MEDICO`, `FACTURACION`, `GERENCIA`, `AUDITORIA` y `ADMIN_TI`.
- **Retiros y cobro:** sugerencia FEFO, clave idempotente (`Reenviar misma clave`), Regla R1 (sin expediente), Regla R2 (lote vencido → `422`), devolución parcial al cierre y simulación de fallo de cobro (`BillingFailed` → `503`).
- **Inventario FEFO, CRM 360° y SCM:** consulta de lotes, solicitud de merma (dispara SoD), ficha 360° de pacientes y alertas de reposición SCM.
- **Aprobaciones SoD:** aprobar/rechazar solicitudes (intenta auto-aprobar para ver `403 SEGREGATION_OF_DUTIES_VIOLATION`) y escalamiento F2.
- **IoT en vivo (SSE):** recepción en tiempo real por sede, inyección de lectura térmica R3 (`14.5 °C` → cuarentena ERP + alerta SCM), simulación R4 (`DeviceOffline`) y comando `cmd/bloqueo`.
- **Centro Gerencial:** 10 KPIs, drill-down (`Sede → Gabinete → Lote`), Asistente IA con RBAC y pruebas de *prompt injection*, y tabla de auditoría inmutable + Inspector HTTP en vivo con `traceId`.
