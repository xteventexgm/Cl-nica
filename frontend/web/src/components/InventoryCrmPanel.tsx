'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, AlertTriangle, UserRoundSearch } from 'lucide-react';
import { ApiCallResult, AuthSession } from '@/lib/api';
import { StatusBadge } from './StatusBadge';

interface Batch {
  id: string;
  batchNumber: string;
  expiresAt: string;
  quantityAvailable: number;
  status: string;
  expiringSoon?: boolean;
  quarantineReason?: string | null;
  product: { sku: string; name: string; requiresColdChain: boolean };
  branch: { code: string };
  cabinet: { code: string };
}

interface Patient {
  id: string;
  documentNumber: string;
  fullName: string;
  segment: string;
  branch: { code: string };
  _count: { encounters: number; opportunities: number; alerts: number };
}

interface ReplenishmentAlert {
  id: string;
  triggerSource: string;
  currentAvailable: number;
  minThreshold: number;
  suggestedQty: number;
  status: string;
  branch: { code: string };
  product: { sku: string; name: string };
}

interface Props {
  session: AuthSession;
  callApi: <T = unknown>(params: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
  }) => Promise<ApiCallResult<T>>;
}

export function InventoryCrmPanel({ session, callApi }: Props) {
  const [batches, setBatches] = useState<Batch[]>([]);
  const [patients, setPatients] = useState<Patient[]>([]);
  const [alerts, setAlerts] = useState<ReplenishmentAlert[]>([]);
  const [patient360, setPatient360] = useState<Record<string, unknown> | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [lotRes, patRes, scmRes] = await Promise.all([
      callApi<Batch[]>({ path: '/erp/batches' }),
      callApi<Patient[]>({ path: '/crm/patients' }),
      callApi<ReplenishmentAlert[]>({ path: '/scm/replenishment-alerts' }),
    ]);
    if (lotRes.ok && lotRes.data) setBatches(lotRes.data);
    if (patRes.ok && patRes.data) setPatients(patRes.data);
    if (scmRes.ok && scmRes.data) setAlerts(scmRes.data);
    else setAlerts([]);
    setLoading(false);
  }, [callApi]);

  useEffect(() => {
    void loadData();
  }, [session.user.id, loadData]);

  async function requestWastage(batch: Batch) {
    setFeedback(null);
    const res = await callApi<{ approvalRequestId?: string }>({
      method: 'POST',
      path: '/erp/wastage',
      body: {
        batchId: batch.id,
        quantity: 1,
        cause: batch.status === 'CUARENTENA' ? 'CADENA_FRIO' : 'DANO_FISICO',
        notes: 'Solicitud de merma desde consola de pruebas',
      },
    });
    setFeedback(
      res.ok
        ? {
            ok: true,
            text: `Merma solicitada sobre ${batch.batchNumber} · Aprobación SoD creada (${res.data?.approvalRequestId}). Cambia a GERENCIA para aprobar.`,
          }
        : { ok: false, text: `HTTP ${res.status} (${res.error?.code}): ${res.error?.message}` },
    );
  }

  async function openPatient360(patientId: string) {
    const res = await callApi<Record<string, unknown>>({ path: `/crm/patients/${patientId}/360` });
    if (res.ok && res.data) {
      setPatient360(res.data);
    } else {
      setFeedback({ ok: false, text: `HTTP ${res.status}: ${res.error?.message}` });
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold text-[#10242d]">
            Inventario FEFO, CRM 360° y Reposición SCM
          </h2>
          <p className="text-sm text-[#4f6670]">
            Lotes ordenados por fecha de vencimiento ascendente, historial clínico 360° y alertas
            automáticas de reposición.
          </p>
        </div>
        <button
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#dde5e9] bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Actualizar
        </button>
      </div>

      {feedback && (
        <div
          className={`rounded-md border px-4 py-3 text-sm ${
            feedback.ok
              ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
              : 'border-rose-200 bg-rose-50 text-rose-900'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Lotes FEFO */}
      <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-[#10242d]">
          Lotes en inventario ({batches.length})
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#dde5e9] text-xs text-[#4f6670]">
                <th className="py-2 pr-3 font-medium">Lote</th>
                <th className="py-2 pr-3 font-medium">Producto</th>
                <th className="py-2 pr-3 font-medium">Ubicación</th>
                <th className="py-2 pr-3 font-medium">Vence</th>
                <th className="py-2 pr-3 font-medium">Stock</th>
                <th className="py-2 pr-3 font-medium">Estado</th>
                <th className="py-2 font-medium">Merma (FARMACIA)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef2f4]">
              {batches.slice(0, 16).map((b) => (
                <tr key={b.id}>
                  <td className="py-2 pr-3 font-mono-code text-xs font-medium">{b.batchNumber}</td>
                  <td className="py-2 pr-3 text-xs">
                    <div>{b.product.name}</div>
                    {b.product.requiresColdChain && (
                      <span className="text-[11px] text-sky-700">Cadena de frío (2–8 °C)</span>
                    )}
                  </td>
                  <td className="py-2 pr-3 font-mono-code text-xs text-[#4f6670]">
                    {b.branch.code} / {b.cabinet.code}
                  </td>
                  <td className="py-2 pr-3 font-mono-code text-xs">
                    {new Date(b.expiresAt).toLocaleDateString()}
                    {b.expiringSoon && (
                      <span className="ml-1.5 text-[11px] font-sans font-medium text-amber-700">
                        Próximo
                      </span>
                    )}
                  </td>
                  <td className="py-2 pr-3 font-mono-code text-xs font-semibold">
                    {b.quantityAvailable}
                  </td>
                  <td className="py-2 pr-3">
                    <StatusBadge value={b.status} />
                  </td>
                  <td className="py-2">
                    {b.quantityAvailable > 0 && (
                      <button
                        onClick={() => void requestWastage(b)}
                        className="rounded border border-[#dde5e9] px-2 py-1 text-xs font-medium text-[#10242d] hover:bg-slate-50"
                      >
                        Solicitar merma (-1)
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Pacientes CRM 360° */}
        <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-[#10242d]">
            Pacientes CRM ({patients.length})
          </h3>
          <div className="space-y-2">
            {patients.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between rounded-md border border-[#eef2f4] px-3 py-2.5"
              >
                <div>
                  <div className="text-sm font-medium text-[#10242d]">{p.fullName}</div>
                  <div className="text-xs text-[#4f6670]">
                    <span className="font-mono-code">{p.documentNumber}</span> · {p.branch.code} ·{' '}
                    {p.segment} · exp: {p._count.encounters}
                  </div>
                </div>
                <button
                  onClick={() => void openPatient360(p.id)}
                  className="inline-flex items-center gap-1 rounded border border-[#0e6f73] px-2.5 py-1 text-xs font-medium text-[#0e6f73] hover:bg-teal-50"
                >
                  <UserRoundSearch className="h-3.5 w-3.5" />
                  Ver 360°
                </button>
              </div>
            ))}
          </div>

          {patient360 && (
            <div className="mt-4 rounded-md border border-teal-200 bg-teal-50/40 p-3">
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold text-[#10242d]">
                  Ficha 360°: {String(patient360.fullName)}
                </span>
                <button
                  onClick={() => setPatient360(null)}
                  className="text-xs text-[#4f6670] hover:underline"
                >
                  Cerrar
                </button>
              </div>
              <pre className="max-h-56 overflow-auto rounded bg-white p-2 text-[11px] font-mono-code text-[#10242d]">
                {JSON.stringify(patient360.summary360, null, 2)}
              </pre>
            </div>
          )}
        </section>

        {/* Alertas SCM */}
        <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-[#10242d]">
            Alertas de reposición SCM ({alerts.length})
          </h3>
          <div className="space-y-2">
            {alerts.slice(0, 8).map((a) => (
              <div
                key={a.id}
                className="flex items-start justify-between gap-2 rounded-md border border-[#eef2f4] px-3 py-2.5"
              >
                <div className="text-xs">
                  <div className="flex items-center gap-1.5 font-medium text-[#10242d]">
                    <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                    {a.product.name}
                  </div>
                  <div className="mt-0.5 text-[#4f6670]">
                    Origen: <span className="font-mono-code font-medium">{a.triggerSource}</span> ·{' '}
                    {a.branch.code} · stock: {a.currentAvailable}/{a.minThreshold} · sugerido:{' '}
                    {a.suggestedQty} u.
                  </div>
                </div>
                <StatusBadge value={a.status} />
              </div>
            ))}
            {alerts.length === 0 && (
              <p className="text-sm text-[#4f6670]">
                Sin alertas visibles (disponible para roles FARMACIA, GERENCIA y AUDITORIA).
              </p>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
