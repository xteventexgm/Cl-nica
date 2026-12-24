#!/usr/bin/env bash
set -euo pipefail

TIMESTAMP=$(date +"%Y%m%d_%H%M%S")
DUMP_DIR="$(dirname "$0")/dumps"
mkdir -p "$DUMP_DIR"
DUMP_FILE="$DUMP_DIR/sig_clinica_${TIMESTAMP}.dump"

echo "[1/4] Ejecutando pg_dump en contenedor sig-postgres..."
docker exec sig-postgres pg_dump -U "${POSTGRES_USER:-sig_admin}" -d "${POSTGRES_DB:-sig_clinica}" -Fc -f "/tmp/sig_clinica_${TIMESTAMP}.dump"
docker cp "sig-postgres:/tmp/sig_clinica_${TIMESTAMP}.dump" "$DUMP_FILE"

echo "[2/4] Preparando BD temporal de verificación..."
docker exec sig-postgres psql -U "${POSTGRES_USER:-sig_admin}" -d postgres -c "DROP DATABASE IF EXISTS sig_clinica_restore_check;"
docker exec sig-postgres psql -U "${POSTGRES_USER:-sig_admin}" -d postgres -c "CREATE DATABASE sig_clinica_restore_check;"

echo "[3/4] Ejecutando pg_restore..."
docker exec sig-postgres pg_restore -U "${POSTGRES_USER:-sig_admin}" -d sig_clinica_restore_check --no-owner "/tmp/sig_clinica_${TIMESTAMP}.dump"

echo "[4/4] Verificando conteo de registros críticos..."
docker exec sig-postgres psql -U "${POSTGRES_USER:-sig_admin}" -d sig_clinica_restore_check -c "
SELECT
  (SELECT COUNT(*) FROM branches) AS branches,
  (SELECT COUNT(*) FROM inventory_batches) AS batches,
  (SELECT COUNT(*) FROM withdrawals) AS withdrawals,
  (SELECT COUNT(*) FROM audit_logs) AS audit_logs;
"

echo "OK: respaldo verificado en $DUMP_FILE"
