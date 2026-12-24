# Backend SIG — Clínica Santa Lucía

API modular en **Node.js 24 LTS + NestJS 11 + TypeScript + Prisma ORM + PostgreSQL 18**.

## 1. Requisitos Previos
- Node.js 24 LTS (`nvm use 24`)
- Docker Desktop (WSL 2)
- Opcional para pruebas de carga y seguridad local: `k6`, `gitleaks`

## 2. Levantar Infraestructura con Docker Compose
Desde la raíz del repositorio:
```powershell
Copy-Item .env.example .env
Copy-Item backend\.env.example backend\.env
docker compose -f infra/docker/docker-compose.yml up -d
```
*(Para incluir n8n y Metabase: `docker compose -f infra/docker/docker-compose.yml --profile full up -d`)*

## 3. Instalar Dependencias, Migrar BD, Aplicar Vistas KPI y Cargar Semillas
```powershell
cd backend
npm install
npx prisma generate
npx prisma db push
docker exec -i sig-postgres psql -U sig_admin -d sig_clinica < prisma/sql/constraints_and_views.sql
npm run prisma:seed
```

## 4. Ejecutar en Desarrollo y Consultar Swagger / OpenAPI
```powershell
npm run start:dev
```
- API base: `http://localhost:3001/api/v1`
- Swagger UI: `http://localhost:3001/api/docs`
- Health: `GET /api/v1/health/live` y `GET /api/v1/health/ready`
- Exportar OpenAPI JSON a `docs/api/openapi.json`: `npm run openapi:export`

## 5. Pruebas y Verificación
```powershell
npm run lint
npm run typecheck
npm run test:cov -- test/unit      # Unitarias (cobertura >= 80% en reglas críticas)
npm run test:integration           # Integración API + PostgreSQL 18
npm run test:security              # Matriz de autorización negativa (403) + SoD + IA
npm run build
```

### Prueba de carga k6 (50 retiros concurrentes sobre 10 unidades)
Con el backend levantado en `localhost:3001`:
```powershell
k6 run tests/load/withdrawals-concurrency.k6.js
```

### Backup y demostración de restauración
```powershell
.\automatizaciones\backups\backup-and-verify.ps1
```

## 6. Usuarios Semilla (Desarrollo / Keycloak Realm `clinica-santa-lucia`)
| Correo | Rol | Sedes | Contraseña Keycloak (dev) |
|---|---|---|---|
| `medico.norte@clinicasantalucia.ec` | `MEDICO` | `sede-norte` | `Clinica2026!` |
| `enfermeria.norte@clinicasantalucia.ec` | `ENFERMERIA` | `sede-norte` | `Clinica2026!` |
| `farmacia.norte@clinicasantalucia.ec` | `FARMACIA` | `sede-norte` | `Clinica2026!` |
| `farmacia.sur@clinicasantalucia.ec` | `FARMACIA` | `sede-sur` | `Clinica2026!` |
| `facturacion.norte@clinicasantalucia.ec` | `FACTURACION` | `sede-norte` | `Clinica2026!` |
| `gerencia@clinicasantalucia.ec` | `GERENCIA` | Global (`sede-norte`, `sede-sur`) | `Clinica2026!` |
| `auditoria@clinicasantalucia.ec` | `AUDITORIA` | Global (solo lectura) | `Clinica2026!` |
| `admin.ti@clinicasantalucia.ec` | `ADMIN_TI` | Global | `Clinica2026!` |
