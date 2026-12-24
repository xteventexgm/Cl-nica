import http from 'k6/http';
import { check } from 'k6';
import { Counter } from 'k6/metrics';

/**
 * Prueba de carga y concurrencia oficial (Caso §9.1 — Plan Equipo 2 v2.0):
 * 50 retiros concurrentes compitiendo por un lote con 10 unidades disponibles.
 * Resultado esperado: exactamente 10 éxitos (201), 40 rechazos (409), stock final = 0.
 *
 * Ejecución:
 *   k6 run -e BASE_URL=http://localhost:3001/api/v1 tests/load/withdrawals-concurrency.k6.js
 */
export const options = {
  scenarios: {
    concurrent_withdrawals: {
      executor: 'per-vu-iterations',
      vus: 50,
      iterations: 1,
      maxDuration: '60s',
    },
  },
  thresholds: {
    http_req_duration: ['p(95)<2000'],
    withdrawals_created: ['count==10'],
    withdrawals_rejected_stock: ['count==40'],
  },
};

const createdCounter = new Counter('withdrawals_created');
const rejectedCounter = new Counter('withdrawals_rejected_stock');

const BASE_URL = __ENV.BASE_URL || 'http://localhost:3001/api/v1';

export function setup() {
  const farLogin = http.post(
    `${BASE_URL}/auth/dev-token`,
    JSON.stringify({ email: 'farmacia.norte@clinicasantalucia.ec' }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  const farToken = farLogin.json('accessToken');

  const enfLogin = http.post(
    `${BASE_URL}/auth/dev-token`,
    JSON.stringify({ email: 'enfermeria.norte@clinicasantalucia.ec' }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  const enfToken = enfLogin.json('accessToken');

  const authFar = { Authorization: `Bearer ${farToken}`, 'Content-Type': 'application/json' };
  const branches = http.get(`${BASE_URL}/branches`, { headers: authFar }).json();
  const sedeNorte = branches.find((b) => b.code === 'sede-norte');
  const gabNorte = sedeNorte.cabinets.find((c) => c.code === 'gab-01');
  const products = http.get(`${BASE_URL}/erp/products`, { headers: authFar }).json();
  const fentanilo = products.find((p) => p.sku === 'MED-FEN-050');
  const encounters = http
    .get(`${BASE_URL}/crm/encounters?status=ACTIVO`, { headers: authFar })
    .json();
  const activeEncounter = encounters[0];

  // Crear lote fresco con EXACTAMENTE 10 unidades para la prueba 50 vs 10
  const batchRes = http.post(
    `${BASE_URL}/erp/batches`,
    JSON.stringify({
      branchId: sedeNorte.id,
      cabinetId: gabNorte.id,
      productId: fentanilo.id,
      batchNumber: `LOT-K6-50VS10-${Date.now()}`,
      expiresAt: new Date(Date.now() + 90 * 86400 * 1000).toISOString(),
      quantityInitial: 10,
      unitCostUsd: 18.5,
    }),
    { headers: authFar },
  );

  return {
    enfToken,
    farToken,
    branchId: sedeNorte.id,
    cabinetId: gabNorte.id,
    encounterId: activeEncounter.id,
    batchId: batchRes.json('id'),
  };
}

export default function (data) {
  const res = http.post(
    `${BASE_URL}/withdrawals`,
    JSON.stringify({
      branchId: data.branchId,
      cabinetId: data.cabinetId,
      encounterId: data.encounterId,
      items: [{ batchId: data.batchId, quantity: 1 }],
    }),
    {
      headers: {
        Authorization: `Bearer ${data.enfToken}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `k6-vu-${__VU}-${data.batchId}`,
      },
    },
  );

  if (res.status === 201) {
    createdCounter.add(1);
  } else if (res.status === 409) {
    rejectedCounter.add(1);
  }

  check(res, {
    'status is 201 (allocated) or 409 (insufficient stock)': (r) =>
      r.status === 201 || r.status === 409,
  });
}

export function teardown(data) {
  const res = http.get(`${BASE_URL}/erp/batches?branchId=${data.branchId}`, {
    headers: { Authorization: `Bearer ${data.farToken}` },
  });
  const batch = res.json().find((b) => b.id === data.batchId);
  console.log(
    `[K6 VERIFICACIÓN] Lote ${data.batchId} → stock final = ${batch.quantityAvailable}, estado = ${batch.status}`,
  );
}
