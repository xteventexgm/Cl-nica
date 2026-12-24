# ADR-006: Gestión documental y evidencias en MinIO (S3) con integridad SHA-256

**Date**: 2026-12-24
**Status**: accepted
**Deciders**: Equipo 2A, Equipo 3B

## Context

El SIG exige gestión documental y evidencias verificables (recetas, actas de merma, guías de recepción SCM y reportes de cuarentena) con trazabilidad auditable y sin saturar PostgreSQL con blobs binarios.

## Decision

Se almacena el contenido binario en **MinIO** (API S3 compatible) en el bucket `sig-documents`, mientras PostgreSQL persiste metadatos (`documents`: entidad asociada, sede, `mimeType`, `sizeBytes`, `uploadedById` y hash criptográfico **SHA-256**). El backend valida tipos MIME permitidos (PDF, PNG, JPEG, CSV, JSON) y tamaño máximo, genera URLs firmadas con expiración corta para descargas y registra cada carga en `audit_logs`.

## Alternatives Considered

### Alternative 1: Guardar archivos como `BYTEA` en PostgreSQL
- **Pros**: Transaccionalidad única.
- **Cons**: Infla el tamaño de backups `pg_dump`, degrada memoria compartida y dificulta migración a S3/R2 en nube.
- **Why not**: Mala práctica para gestión documental empresarial.

### Alternative 2: Disco local del contenedor Backend
- **Pros**: Simplicidad inicial.
- **Cons**: Pérdida de archivos al escalar o recrear contenedores.
- **Why not**: Incompatible con despliegue reproducible en nube.

## Consequences

### Positive
- Portabilidad directa a AWS S3, Cloudflare R2 o GCS cambiando solo variables `MINIO_*`.
- Integridad demostrable de cada evidencia mediante verificación SHA-256.

### Negative
- Requiere sincronizar el bucket en backups y gestionar caída parcial de MinIO.

### Risks
- MinIO temporalmente no disponible: el backend devuelve error controlado `503` en carga de adjuntos sin afectar retiros ni facturación (degradación controlada).
