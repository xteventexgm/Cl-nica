# SIG Clínica Santa Lucía — Aplicación Móvil (Expo SDK 57 / React Native)

Aplicación móvil clínica y operativa para la custodia de medicamentos controlados e insumos de alto costo de **Clínica Santa Lucía (Sede Norte y Sede Sur, Machala)**. Consume exactamente la misma API REST `/api/v1` y el flujo SSE en tiempo real que la consola web (`frontend/web`).

---

## 1. Stack Tecnológico

- **Framework:** React Native `0.86.3` + Expo SDK `57` + TypeScript `6` (`strict: true`).
- **Navegación:** Expo Router (`src/app/`) con rutas tipadas (`experiments.typedRoutes`) y React Compiler habilitado.
- **Estado servidor y caché:** `@tanstack/react-query` v5 (limpieza total de caché al cambiar de usuario/sede).
- **Seguridad y Autenticación:** `expo-auth-session` (Keycloak OIDC PKCE) + `expo-secure-store` (almacenamiento cifrado en Keychain/Keystore) + selector rápido `dev-token` para pruebas en modo `hybrid`.
- **Hardware móvil y contingencia:**
  - `expo-camera` (`CameraView`) para escaneo de códigos QR/barras de lotes y SKU.
  - `expo-image-picker` para captura fotográfica/galería con subida Base64 a MinIO (`POST /api/v1/documents`) y verificación **SHA-256**.
  - Detección automática de módulo nativo NFC en **Expo Development Build** (`eas.json`) con **Simulador RFID controlado** (`SIMULATED_RFID_CARDS`) para pruebas en emulador o Expo Go.
  - `@react-native-community/netinfo` para banner offline y soporte de contingencia `MANUAL_CONTINGENCY` cuando el gabinete está `OFFLINE`.
- **Tiempo real:** Cliente SSE (`src/api/sse.ts`) sobre `XMLHttpRequest` compatible con Hermes/React Native con reconexión exponencial e invalidación automática de caché de inventario/alertas IoT.

---

## 2. Requisitos Previos

1. **Node.js 24 LTS** (`nvm use 24`) y `npm` 11+.
2. **Backend SIG corriendo en el puerto `3001`** (`backend/README.md`) con Docker Compose levantado (`infra/docker/docker-compose.yml`).
3. Para pruebas en dispositivo/emulador:
   - **Emulador Android** (Android Studio AVD), o
   - **Teléfono Android/iOS físico** en la misma red Wi-Fi (Expo Go para pruebas rápidas sin NFC nativo, o **Development Build** mediante `eas.json` para módulos nativos completos).

---

## 3. Configuración de Variables de Entorno (`.env`)

Copiar `.env.example` a `.env` dentro de `frontend/mobile/`:

```powershell
Copy-Item .env.example .env
```

Variables disponibles:

```env
# Emulador Android: http://10.0.2.2:3001/api/v1
# Simulador iOS / Web: http://localhost:3001/api/v1
# Celular físico en la misma Wi-Fi: http://<IP_LAN_DE_TU_PC>:3001/api/v1
EXPO_PUBLIC_API_URL=http://10.0.2.2:3001/api/v1
EXPO_PUBLIC_AUTH_MODE=hybrid
EXPO_PUBLIC_KEYCLOAK_ISSUER=http://10.0.2.2:8080/realms/clinica-santa-lucia
EXPO_PUBLIC_KEYCLOAK_CLIENT_ID=sig-mobile
```

> **Tip práctico:** No necesitas recompilar ni reiniciar Metro para cambiar de emulador a celular físico. En la pantalla de **Login**, abre la sección **"Configuración de servidor (IP LAN / Emulador)"**, ingresa la URL del backend (por ejemplo `http://192.168.1.25:3001/api/v1`) y pulsa **Probar `/health/ready`**. La URL se guarda en `SecureStore`.

### Nota de conectividad en celular físico (Windows)
1. Obtén tu IP LAN ejecutando `ipconfig` (busca *Dirección IPv4* en tu adaptador Wi-Fi).
2. Asegúrate de que el Firewall de Windows permita tráfico entrante TCP en el puerto `3001` en red privada.
3. El backend escucha en `0.0.0.0:3001` y acepta peticiones móviles sin CORS en apps nativas (y en Web acepta `localhost:8081` y `localhost:19006`).

---

## 4. Arranque y Scripts Disponibles

Desde `frontend/mobile/`:

```powershell
# Instalar dependencias
npm install

# Iniciar Metro Bundler (muestra QR para Expo Go o Development Build)
npm start

# Abrir directamente en Android / iOS / Web
npm run android
npm run ios
npm run web

# Verificación de tipos TypeScript (strict)
npm run typecheck

# Ejecutar pruebas unitarias y de componentes (Jest + RNTL)
npm test

# Exportar bundle de producción Android (verificación de empaquetado Metro)
npm run export:android
```

### Builds nativos con EAS (`eas.json`)

El proyecto incluye perfiles listos en [`eas.json`](./eas.json):
- `development`: Expo Development Client (`developmentClient: true`) para compilar módulos nativos (cámara, NFC nativo en Android/iOS, Keycloak redirect `sigclinica://`).
- `preview`: APK Android instalable directamente para demostraciones en campo sin tienda (`buildType: "apk"`).
- `production`: AAB / IPA listo para distribución.

```powershell
# Ejemplo de generación de APK de desarrollo o preview en EAS
npx eas-cli@latest build --profile development --platform android
npx eas-cli@latest build --profile preview --platform android
```

---

## 5. Arquitectura de Carpetas (`src/`)

```text
frontend/mobile/
├── __tests__/               # Pruebas Jest + React Native Testing Library (RBAC/SoD, API client, RFID, UI)
├── assets/                  # Íconos, splash screen y recursos gráficos
├── src/
│   ├── api/                 # api-types.ts (copia oficial de docs/api), client.ts, endpoints.ts, sse.ts
│   ├── app/                 # Rutas Expo Router
│   │   ├── (auth)/login.tsx # Login Keycloak OIDC PKCE + dev-token + selector IP LAN
│   │   ├── (tabs)/          # Navegación por rol: Inicio, Retiros, Expedientes, Aprobaciones, Inventario/IoT
│   │   ├── withdrawals/[id].tsx # Detalle de retiro: vincular expediente, cierre con devolución, facturación (Saga 503), MinIO
│   │   ├── patients/[id].tsx    # CRM 360° de paciente con alergias, encuentros, retiros y documentos
│   │   └── modals/          # scanner.tsx (NFC/QR/RFID sim), document-upload.tsx (MinIO SHA-256), kpis-ai.tsx (10 KPIs + IA RBAC)
│   ├── auth/                # auth.context.tsx (SecureStore + OIDC) y permissions.ts (matriz 7 roles + SoD)
│   ├── components/          # NetworkBanner.tsx y primitivas clínicas en ui/index.tsx
│   ├── hooks/               # use-api.ts (React Query) y use-sse.tsx (canal tiempo real)
│   ├── services/            # rfid-scanner.ts (detección NFC nativa + tarjetas RFID semilla)
│   ├── theme/               # tokens.ts (paleta clínica, espaciado, tipografía)
│   └── utils/               # formatters.ts (Intl hoist) e idempotency.ts
├── app.json                 # Permisos CAMERA/NFC, scheme sigclinica, plugins Expo
├── eas.json                 # Perfiles development, preview (APK) y production
└── jest.config.js           # Configuración jest-expo + alias @/*
```

---

## 6. Documentación Relacionada

- **Manual de Usuario y Guión de Defensa Móvil:** [`docs/manuales/MANUAL_MOVIL_EXPO.md`](../../docs/manuales/MANUAL_MOVIL_EXPO.md)
- **Guía del Backend y Contratos `/api/v1`:** [`docs/api/BACKEND_GUIA_FRONTEND.md`](../../docs/api/BACKEND_GUIA_FRONTEND.md)
- **Tipos TypeScript oficiales:** [`docs/api/api-types.ts`](../../docs/api/api-types.ts)
