<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## SIG Clínica Santa Lucía — Integración con Backend (`/api/v1`)

Antes de crear o modificar pantallas/servicios en `frontend/web/`:
1. Lee `../../docs/api/BACKEND_GUIA_FRONTEND.md` (contiene todos los endpoints, roles, errores, reglas FEFO/R1/R2/R3/R4/SoD y SSE).
2. Usa los tipos exactos definidos en `src/lib/api-types.ts` (espejo de `../../docs/api/api-types.ts`) y `../../docs/api/openapi.json`.
3. **Importante:** el backend usa `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true })`, por lo que rechaza con `400` cualquier campo extra en el JSON que no esté en el DTO.
4. `POST /api/v1/withdrawals` exige siempre la cabecera `Idempotency-Key` (mínimo 6 caracteres).
5. Respeta el rol activo y el aislamiento por sede (`branchId`); para SSE (`/api/v1/iot/stream`) pasa `?access_token=<jwt>`.
