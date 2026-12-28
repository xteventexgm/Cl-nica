# Manual de Usuario y Demostración — Aplicación Móvil SIG (Expo / React Native)

**Proyecto:** Sistema de Información Gerencial (SIG) — Custodia de Medicamentos Controlados e Insumos de Alto Costo  
**Institución:** Clínica Santa Lucía (Sede Norte y Sede Sur, Machala)  
**Cliente Móvil:** `frontend/mobile/` (Expo SDK 57 · React Native 0.86 · Expo Router)

---

## 1. Propósito y Alcance

La aplicación móvil está diseñada para el trabajo en campo dentro de quirófanos, farmacia interna, enfermería y supervisión gerencial. Permite ejecutar en segundos operaciones críticas que exigen trazabilidad, control de sede, FEFO, captura de evidencias fotográficas y alertas IoT en tiempo real, consumiendo exactamente los mismos endpoints `/api/v1` y políticas de seguridad del backend que la web.

---

## 2. Conexión Inicial (Emulador vs. Celular Físico)

1. Verifica que Docker y el backend SIG estén levantados en el puerto `3001`:
   - `GET http://localhost:3001/api/v1/health/ready` debe responder `200 OK` (`status: "ok"`).
2. En `frontend/mobile/` inicia Expo:
   ```powershell
   npm start
   ```
3. Selecciona tu entorno de ejecución:
   - **Emulador Android:** Presiona `a`. Por defecto la app apunta a `http://10.0.2.2:3001/api/v1`.
   - **Celular físico (Expo Go o Development Build):** Escanea el QR con el teléfono conectado a la **misma red Wi-Fi**. En la pantalla de **Login**, abre **"Configuración de servidor (IP LAN / Emulador)"**, coloca `http://<TU_IP_LAN>:3001/api/v1` y presiona **Probar `/health/ready`**.

---

## 3. Roles y Acceso en la App Móvil

La barra inferior de pestañas y las acciones visibles se adaptan automáticamente al rol autenticado (y el backend reafirma cada permiso y sede en servidor):

| Rol | Sede Semilla | Pestañas y Acciones Principales |
|---|---|---|
| **MÉDICO** (`dr.norte@...`) | Norte | Inicio, Retiros (FEFO/RFID/R1), Expedientes + CRM 360°, Evidencias MinIO |
| **ENFERMERÍA** (`enf.norte@...`) | Norte | Inicio, Retiros (FEFO/RFID/R1), Expedientes + CRM 360°, Evidencias MinIO |
| **FARMACIA** (`farm.norte@...` / `farm.sur@...`) | Norte / Sur | Inicio, Retiros, Aprobaciones (SoD), Inventario & IoT (cuarentena, mermas, bloqueo gabinete, R3), KPIs/IA |
| **FACTURACIÓN** (`fact.norte@...`) | Norte | Inicio, Retiros (facturación + prueba compensación Saga 503), KPIs/IA |
| **GERENCIA** (`gerencia@...`) | Global (Norte + Sur) | Inicio, Retiros (consulta), Expedientes + CRM 360°, Aprobaciones (mermas/OC/R1), Inventario & IoT, KPIs + Asistente IA |
| **AUDITORÍA** (`auditoria@...`) | Global (Solo lectura) | Inicio, Retiros (lectura), Expedientes + CRM 360°, Aprobaciones (lectura), Inventario & IoT (lectura), KPIs + IA |
| **ADMIN TI** (`admin.ti@...`) | Global | Inicio, Inventario & IoT (control de gabinetes y simulaciones IoT) |

---

## 4. Guión Paso a Paso de Flujos Críticos (Defensa / Pruebas)

### Flujo A — Retiro Controlado FEFO con Escáner QR/RFID e Idempotencia
1. Inicia sesión como **MÉDICO (`Sede Norte`)**.
2. En la pestaña **Retiros**, presiona **Escanear RFID / QR**:
   - Si usas cámara real, apunta a un código QR con el número de lote (`LOT-PRO-2026-A`) o SKU (`MED-CTRL-001`).
   - En emulador o sin lector NFC físico, selecciona la tarjeta simulada **`RFID-PRO-A-001` (Propofol 200 mg FEFO)**.
3. Verifica que el formulario cargue el lote sugerido por **FEFO** y muestre una `Idempotency-Key` generada automáticamente.
4. Deja el expediente sin seleccionar para activar **Regla R1** (retiro sin expediente) y pulsa **Registrar Retiro**.
   - Resultado esperado: estado `PENDIENTE_EXPEDIENTE` + creación automática de aprobación en cola.
5. **Prueba de Idempotencia:** Pulsa **"Reutilizar misma Idempotency-Key"** y vuelve a enviar el mismo retiro.
   - Resultado esperado: el backend devuelve el mismo registro existente sin descontar stock dos veces.

### Flujo B — Bloqueo Obligatorio por Lote Vencido (Regla R2 → HTTP 422)
1. En **Retiros → Escanear RFID / QR**, selecciona la tarjeta simulada **`RFID-FEN-EXP-DEMO` (Lote Vencido)**.
2. Intenta registrar un retiro con ese lote.
   - Resultado esperado: banner rojo **"Regla R2 — Lote bloqueado (422)"** mostrando `code: BATCH_EXPIRED` y `traceId`.

### Flujo C — Segregación de Funciones (SoD → HTTP 403)
1. Inicia sesión como **FARMACIA (`Sede Norte`)** y ve a **Inventario & IoT**.
2. En un lote disponible, solicita una **Merma (`WASTAGE_APPROVAL`)** o un retiro R1 sin expediente.
3. Ve a la pestaña **Aprobaciones**:
   - La app detecta `requestedBy.id === currentUser.id` y muestra la advertencia visual de **Segregación de Funciones (SoD)** impidiendo la auto-aprobación (y si se fuerza contra el API, el servidor responde `403 SEGREGATION_OF_DUTIES_VIOLATION` con `traceId`).
4. Cambia de usuario a **GERENCIA** y aprueba o rechaza la solicitud ingresando notas de auditoría.

### Flujo D — Ciclo Completo de Retiro, Evidencia MinIO (SHA-256) y Compensación de Facturación (503)
1. Abre cualquier retiro de la lista tocando su tarjeta (`/withdrawals/[id]`).
2. **Vincular expediente:** Selecciona un expediente activo de la sede y pulsa **Vincular Expediente** (`VINCULADO`).
3. **Adjuntar evidencia fotográfica:** Pulsa **Subir Evidencia Fotográfica (MinIO)**, toma una foto o selecciona imagen de galería y confirma.
   - La app envía Base64 a `POST /api/v1/documents`, guarda el binario en MinIO y muestra el **hash SHA-256** verificado.
4. **Cerrar retiro:** Registra cantidad administrada y devuelta (`CERRADO`).
5. Cambia a **FACTURACIÓN**, abre el retiro `CERRADO`:
   - Activa **"Simular fallo del servicio de facturación"** → el backend responde `503 BILLING_FAILED_COMPENSATED`, ejecuta la compensación Saga y marca el retiro en `PENDIENTE_CONCILIACION`.
   - Desactiva la simulación y factura nuevamente → estado final `FACTURADO`.

### Flujo E — Telemetría IoT en Tiempo Real (SSE), Regla R3 y Modo Contingencia Offline
1. Observa el indicador **SSE** en la cabecera (verde `SSE LIVE` cuando el stream `/api/v1/iot/stream` está activo).
2. Con **FARMACIA** o **GERENCIA**, entra a **Inventario & IoT**:
   - Pulsa **Simular Excursión Térmica (R3)** en un gabinete con cadena de frío (`11.5 °C` > `8 °C`).
   - El stream SSE empuja la alerta en tiempo real hacia **Inicio** e invalida el caché de lotes para reflejar `CUARENTENA`.
   - Prueba los comandos remotos **Bloquear** / **Desbloquear** gabinete (`QoS 1` vía backend/MQTT).
3. Si el gabinete figura `OFFLINE`, el formulario de retiros habilita automáticamente el banner y modo **`MANUAL_CONTINGENCY`** para continuar operando con auditoría obligatoria.

### Flujo F — CRM 360° de Paciente y Asistente Gerencial IA con RBAC
1. Desde **Expedientes**, toca cualquier paciente para abrir **CRM 360°** (`/patients/[id]`): consulta alertas clínicas/alergias destacadas en rojo, historial de encuentros, retiros y documentos.
2. Desde **Inicio**, abre **KPIs y Asistente IA** (`/modals/kpis-ai`):
   - Revisa los **10 KPIs** (Stockout, Retiros sin expediente, Tiempo de cierre, Cadena de frío, Mermas, etc.).
   - Ejecuta los botones de prueba rápida del asistente IA: consulta autorizada (con citas a vistas SQL) vs. prueba de **acceso cruzado de sede** o **prompt injection** (bloqueados con `403` y `traceId`).

---

## 5. Solución de Problemas Frecuentes

| Síntoma | Causa Probable | Solución |
|---|---|---|
| `NETWORK_UNREACHABLE` en celular físico | La app apunta a `10.0.2.2` (solo emulador) o Firewall bloquea puerto `3001` | Configura `http://<IP_LAN>:3001/api/v1` en el desplegable del Login y permite TCP `3001` en Firewall |
| Badge `SSE RECONNECT` constante | Backend detenido o URL incorrecta | Verifica `GET /api/v1/health/ready` y pulsa reconectar / reinicia sesión |
| Cámara no abre en escáner o evidencias | Permiso `CAMERA` denegado en el sistema | Concede permiso de cámara desde Ajustes del teléfono o usa el Simulador RFID integrado |
| NFC muestra "Solo Development Build" | Ejecución dentro de Expo Go estándar | Esperado en Expo Go; usa el Simulador RFID/QR o compila con `eas build --profile development` |
| Error `403 BRANCH_ACCESS_DENIED` | El usuario pertenece a Sede Norte e intentó consultar/modificar Sede Sur | Comportamiento correcto de seguridad multi-sede; inicia sesión con usuario de la sede destino o Gerencia |
