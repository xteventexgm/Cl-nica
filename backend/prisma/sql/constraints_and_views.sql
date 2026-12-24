-- ============================================================================
-- SIG Clínica Santa Lucía — Constraints críticos, Auditoría inmutable y 10 KPIs
-- Aplicado en migración PostgreSQL 18 (fuente única para API, Next.js y Metabase)
-- ============================================================================

-- 1. Constraints de integridad física y Segregación de Funciones (SoD) en BD
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_batches_qty_non_negative') THEN
    ALTER TABLE inventory_batches
      ADD CONSTRAINT chk_batches_qty_non_negative
      CHECK (quantity_available >= 0 AND quantity_reserved >= 0);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_approval_sod_no_self_decision') THEN
    ALTER TABLE approval_requests
      ADD CONSTRAINT chk_approval_sod_no_self_decision
      CHECK (decided_by_id IS NULL OR decided_by_id <> requested_by_id);
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'chk_invoice_totals_non_negative') THEN
    ALTER TABLE invoices
      ADD CONSTRAINT chk_invoice_totals_non_negative
      CHECK (subtotal_usd >= 0 AND tax_usd >= 0 AND total_usd >= 0);
  END IF;
END $$;

-- 2. Trigger de inmutabilidad (append-only) sobre audit_logs
CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only: UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW
  EXECUTE FUNCTION prevent_audit_log_mutation();

-- 3. Vistas SQL oficiales de los 10 KPI (Catálogo Equipo 3A + Equipo 1 + Equipo 2A)

-- KPI-01: Tasa de merma por vencimiento y causa (%)
CREATE OR REPLACE VIEW v_kpi_01_merma_vencimiento AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  b.name AS branch_name,
  COALESCE(SUM(w.total_cost_usd) FILTER (WHERE w.status = 'APROBADA'), 0)::numeric(12,2) AS wastage_total_usd,
  COALESCE(SUM(w.total_cost_usd) FILTER (WHERE w.status = 'APROBADA' AND w.cause = 'VENCIMIENTO'), 0)::numeric(12,2) AS wastage_expiry_usd,
  COALESCE(SUM(w.total_cost_usd) FILTER (WHERE w.status = 'APROBADA' AND w.cause = 'CADENA_FRIO'), 0)::numeric(12,2) AS wastage_cold_chain_usd,
  COALESCE((SELECT SUM(ib.quantity_initial * ib.unit_cost_usd) FROM inventory_batches ib WHERE ib.branch_id = b.id), 0)::numeric(12,2) AS inventory_baseline_usd,
  CASE
    WHEN COALESCE((SELECT SUM(ib.quantity_initial * ib.unit_cost_usd) FROM inventory_batches ib WHERE ib.branch_id = b.id), 0) = 0 THEN 0
    ELSE ROUND(
      (COALESCE(SUM(w.total_cost_usd) FILTER (WHERE w.status = 'APROBADA'), 0) * 100.0) /
      NULLIF((SELECT SUM(ib.quantity_initial * ib.unit_cost_usd) FROM inventory_batches ib WHERE ib.branch_id = b.id), 0),
      2
    )
  END AS wastage_rate_pct
FROM branches b
LEFT JOIN wastage_records w ON w.branch_id = b.id
GROUP BY b.id, b.code, b.name;

-- KPI-02: Capital en riesgo a vencer en ventana parametrizable (30/60 días) o cuarentena (USD)
CREATE OR REPLACE VIEW v_kpi_02_capital_en_riesgo AS
WITH cfg AS (
  SELECT COALESCE((SELECT value::int FROM system_settings WHERE key = 'EXPIRY_WARNING_DAYS'), 30) AS warn_days
)
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  b.name AS branch_name,
  (SELECT warn_days FROM cfg) AS warning_window_days,
  COALESCE(SUM(ib.quantity_available * ib.unit_cost_usd) FILTER (
    WHERE ib.status = 'DISPONIBLE' AND ib.expires_at <= NOW() + ((SELECT warn_days FROM cfg) || ' days')::interval
  ), 0)::numeric(12,2) AS expiring_capital_usd,
  COALESCE(SUM(ib.quantity_available * ib.unit_cost_usd) FILTER (WHERE ib.status = 'CUARENTENA'), 0)::numeric(12,2) AS quarantine_capital_usd,
  COALESCE(SUM(ib.quantity_available * ib.unit_cost_usd) FILTER (
    WHERE ib.status IN ('CUARENTENA', 'VENCIDO')
       OR (ib.status = 'DISPONIBLE' AND ib.expires_at <= NOW() + ((SELECT warn_days FROM cfg) || ' days')::interval)
  ), 0)::numeric(12,2) AS total_capital_at_risk_usd
FROM branches b
LEFT JOIN inventory_batches ib ON ib.branch_id = b.id
GROUP BY b.id, b.code, b.name;

-- KPI-03: Costo de medicamentos controlados por especialista (USD)
CREATE OR REPLACE VIEW v_kpi_03_costo_especialista AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  u.id AS specialist_id,
  u.full_name AS specialist_name,
  COUNT(DISTINCT w.id)::int AS withdrawals_count,
  COALESCE(SUM(wi.quantity_used * wi.unit_cost_usd), 0)::numeric(12,2) AS total_cost_usd,
  COALESCE(SUM(wi.quantity_used * wi.unit_price_usd), 0)::numeric(12,2) AS total_billed_value_usd
FROM withdrawals w
JOIN branches b ON b.id = w.branch_id
JOIN users u ON u.id = COALESCE(w.specialist_id, w.requested_by_id)
JOIN withdrawal_items wi ON wi.withdrawal_id = w.id
WHERE w.status IN ('CERRADO', 'FACTURADO')
GROUP BY b.id, b.code, u.id, u.full_name;

-- KPI-04: Retiros vinculados a expediente vs. sin expediente (%)
CREATE OR REPLACE VIEW v_kpi_04_retiros_expediente AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  COUNT(w.id)::int AS total_withdrawals,
  COUNT(w.id) FILTER (WHERE w.encounter_id IS NOT NULL)::int AS linked_withdrawals,
  COUNT(w.id) FILTER (WHERE w.encounter_id IS NULL)::int AS unlinked_withdrawals,
  CASE
    WHEN COUNT(w.id) = 0 THEN 100.00
    ELSE ROUND((COUNT(w.id) FILTER (WHERE w.encounter_id IS NOT NULL) * 100.0) / COUNT(w.id), 2)
  END AS linked_rate_pct
FROM branches b
LEFT JOIN withdrawals w ON w.branch_id = b.id
GROUP BY b.id, b.code;

-- KPI-05: Tasa de conciliación retiro–cobro (%)
CREATE OR REPLACE VIEW v_kpi_05_conciliacion_cobro AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  COUNT(w.id) FILTER (WHERE w.status IN ('CERRADO', 'FACTURADO', 'PENDIENTE_CONCILIACION'))::int AS closed_or_billed_count,
  COUNT(w.id) FILTER (WHERE w.status = 'FACTURADO')::int AS invoiced_count,
  CASE
    WHEN COUNT(w.id) FILTER (WHERE w.status IN ('CERRADO', 'FACTURADO', 'PENDIENTE_CONCILIACION')) = 0 THEN 100.00
    ELSE ROUND(
      (COUNT(w.id) FILTER (WHERE w.status = 'FACTURADO') * 100.0) /
      NULLIF(COUNT(w.id) FILTER (WHERE w.status IN ('CERRADO', 'FACTURADO', 'PENDIENTE_CONCILIACION')), 0),
      2
    )
  END AS reconciliation_rate_pct
FROM branches b
LEFT JOIN withdrawals w ON w.branch_id = b.id
GROUP BY b.id, b.code;

-- KPI-06: Cumplimiento FEFO en dispensación (%)
CREATE OR REPLACE VIEW v_kpi_06_cumplimiento_fefo AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  COUNT(wi.id)::int AS total_dispensed_items,
  COUNT(wi.id) FILTER (WHERE wi.fefo_compliant = true)::int AS fefo_compliant_items,
  CASE
    WHEN COUNT(wi.id) = 0 THEN 100.00
    ELSE ROUND((COUNT(wi.id) FILTER (WHERE wi.fefo_compliant = true) * 100.0) / COUNT(wi.id), 2)
  END AS fefo_compliance_pct
FROM branches b
LEFT JOIN withdrawals w ON w.branch_id = b.id
LEFT JOIN withdrawal_items wi ON wi.withdrawal_id = w.id
GROUP BY b.id, b.code;

-- KPI-07: Cumplimiento de entrega de proveedores (%)
CREATE OR REPLACE VIEW v_kpi_07_cumplimiento_proveedores AS
SELECT
  s.id AS supplier_id,
  s.code AS supplier_code,
  s.name AS supplier_name,
  COUNT(po.id) FILTER (WHERE po.status IN ('RECIBIDA', 'RECIBIDA_PARCIAL'))::int AS delivered_orders,
  COUNT(po.id) FILTER (WHERE po.status = 'RECIBIDA' AND (po.expected_delivery IS NULL OR po.delivered_at <= po.expected_delivery))::int AS on_time_orders,
  CASE
    WHEN COUNT(po.id) FILTER (WHERE po.status IN ('RECIBIDA', 'RECIBIDA_PARCIAL')) = 0 THEN 100.00
    ELSE ROUND(
      (COUNT(po.id) FILTER (WHERE po.status = 'RECIBIDA' AND (po.expected_delivery IS NULL OR po.delivered_at <= po.expected_delivery)) * 100.0) /
      NULLIF(COUNT(po.id) FILTER (WHERE po.status IN ('RECIBIDA', 'RECIBIDA_PARCIAL')), 0),
      2
    )
  END AS otif_pct
FROM suppliers s
LEFT JOIN purchase_orders po ON po.supplier_id = s.id
GROUP BY s.id, s.code, s.name;

-- KPI-08: Tiempo medio de aprobación crítica (min) y % escaladas
CREATE OR REPLACE VIEW v_kpi_08_aprobaciones_criticas AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  COUNT(ar.id)::int AS total_requests,
  COUNT(ar.id) FILTER (WHERE ar.escalated_at IS NOT NULL)::int AS escalated_requests,
  COALESCE(ROUND(AVG(EXTRACT(EPOCH FROM (ar.decided_at - ar.created_at)) / 60.0) FILTER (WHERE ar.decided_at IS NOT NULL)::numeric, 2), 0) AS avg_approval_minutes,
  CASE
    WHEN COUNT(ar.id) = 0 THEN 0.00
    ELSE ROUND((COUNT(ar.id) FILTER (WHERE ar.escalated_at IS NOT NULL) * 100.0) / COUNT(ar.id), 2)
  END AS escalated_rate_pct
FROM branches b
LEFT JOIN approval_requests ar ON ar.branch_id = b.id
GROUP BY b.id, b.code;

-- KPI-09 (IoT): % de tiempo en rango térmico (2–8 °C) por gabinete/sede
CREATE OR REPLACE VIEW v_kpi_09_iot_rango_termico AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  c.id AS cabinet_id,
  c.code AS cabinet_code,
  COUNT(t.id)::int AS total_temp_readings,
  COUNT(t.id) FILTER (WHERE t.value_numeric BETWEEN c.temp_min_c AND c.temp_max_c)::int AS in_range_readings,
  CASE
    WHEN COUNT(t.id) = 0 THEN 100.00
    ELSE ROUND((COUNT(t.id) FILTER (WHERE t.value_numeric BETWEEN c.temp_min_c AND c.temp_max_c) * 100.0) / COUNT(t.id), 2)
  END AS in_range_pct
FROM cabinets c
JOIN branches b ON b.id = c.branch_id
LEFT JOIN iot_telemetry t ON t.cabinet_id = c.id AND t.metric_type = 'temp'
GROUP BY b.id, b.code, c.id, c.code;

-- KPI-10 (IoT): Latencia de alerta IoT (ms/s) y disponibilidad de dispositivos (%)
CREATE OR REPLACE VIEW v_kpi_10_iot_latencia_disponibilidad AS
SELECT
  b.id AS branch_id,
  b.code AS branch_code,
  COUNT(DISTINCT d.id)::int AS total_devices,
  COUNT(DISTINCT d.id) FILTER (WHERE d.status = 'ONLINE')::int AS online_devices,
  CASE
    WHEN COUNT(DISTINCT d.id) = 0 THEN 100.00
    ELSE ROUND((COUNT(DISTINCT d.id) FILTER (WHERE d.status = 'ONLINE') * 100.0) / COUNT(DISTINCT d.id), 2)
  END AS availability_pct,
  COALESCE(ROUND((AVG(a.latency_ms) / 1000.0)::numeric, 3), 0) AS avg_alert_latency_sec
FROM branches b
LEFT JOIN iot_devices d ON d.branch_id = b.id
LEFT JOIN iot_alerts a ON a.branch_id = b.id
GROUP BY b.id, b.code;

-- 4. Permisos estrictos de solo lectura para sig_ai_readonly (solo vistas autorizadas)
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'sig_ai_readonly') THEN
    GRANT SELECT ON
      v_kpi_01_merma_vencimiento,
      v_kpi_02_capital_en_riesgo,
      v_kpi_03_costo_especialista,
      v_kpi_04_retiros_expediente,
      v_kpi_05_conciliacion_cobro,
      v_kpi_06_cumplimiento_fefo,
      v_kpi_07_cumplimiento_proveedores,
      v_kpi_08_aprobaciones_criticas,
      v_kpi_09_iot_rango_termico,
      v_kpi_10_iot_latencia_disponibilidad,
      branches,
      cabinets,
      products,
      demand_forecasts
    TO sig_ai_readonly;
  END IF;
END $$;
