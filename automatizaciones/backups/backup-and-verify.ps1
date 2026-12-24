# Respaldo y demostración automatizada de restauración PostgreSQL 18 (Docker)
# Uso: .\automatizaciones\backups\backup-and-verify.ps1

$ErrorActionPreference = "Stop"
$timestamp = Get-Date -Format "yyyyMMdd_HHmmss"
$backupDir = Join-Path $PSScriptRoot "dumps"
New-Item -ItemType Directory -Path $backupDir -Force | Out-Null
$dumpFile = Join-Path $backupDir "sig_clinica_$timestamp.dump"

Write-Host "[1/4] Generando respaldo pg_dump en formato custom..."
docker exec sig-postgres pg_dump -U sig_admin -d sig_clinica -Fc -f "/tmp/sig_clinica_$timestamp.dump"
docker cp "sig-postgres:/tmp/sig_clinica_$timestamp.dump" $dumpFile

Write-Host "[2/4] Creando base de verificación temporal sig_clinica_restore_check..."
docker exec sig-postgres psql -U sig_admin -d postgres -c "DROP DATABASE IF EXISTS sig_clinica_restore_check;"
docker exec sig-postgres psql -U sig_admin -d postgres -c "CREATE DATABASE sig_clinica_restore_check;"

Write-Host "[3/4] Restaurando respaldo con pg_restore..."
docker exec sig-postgres pg_restore -U sig_admin -d sig_clinica_restore_check --no-owner "/tmp/sig_clinica_$timestamp.dump"

Write-Host "[4/4] Verificando integridad de tablas críticas (sedes, lotes, retiros, auditoría)..."
docker exec sig-postgres psql -U sig_admin -d sig_clinica_restore_check -c "
SELECT
  (SELECT COUNT(*) FROM branches) AS branches,
  (SELECT COUNT(*) FROM inventory_batches) AS batches,
  (SELECT COUNT(*) FROM withdrawals) AS withdrawals,
  (SELECT COUNT(*) FROM audit_logs) AS audit_logs;
"

Write-Host "Respaldo y verificación completados exitosamente: $dumpFile"
