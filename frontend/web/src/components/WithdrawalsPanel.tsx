'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Repeat, ShieldAlert, CheckCircle2, Receipt } from 'lucide-react';
import { ApiCallResult, AuthSession } from '@/lib/api';
import { StatusBadge } from './StatusBadge';

interface Branch {
  id: string;
  code: string;
  name: string;
  cabinets: Array<{ id: string; code: string; name: string; status: string; isLocked: boolean }>;
}

interface Batch {
  id: string;
  branchId: string;
  cabinetId: string;
  productId: string;
  batchNumber: string;
  expiresAt: string;
  quantityAvailable: number;
  status: string;
  product: { id: string; sku: string; name: string; requiresColdChain: boolean };
  branch: { id: string; code: string };
  cabinet: { id: string; code: string };
}

interface Encounter {
  id: string;
  code: string;
  branchId: string;
  procedureName: string;
  status: string;
  patient: { fullName: string };
}

interface Withdrawal {
  id: string;
  code: string;
  status: string;
  fefoCompliant: boolean;
  origin: string;
  createdAt: string;
  encounter?: { id: string; code: string; patient: { fullName: string } } | null;
  branch: { code: string };
  cabinet: { code: string };
  requestedBy: { fullName: string; role: string };
  items: Array<{
    id: string;
    quantityRequested: number;
    quantityUsed: number;
    quantityReturned: number;
    product: { sku: string; name: string };
    batch: { batchNumber: string };
  }>;
}

interface Props {
  session: AuthSession;
  callApi: <T = unknown>(params: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
    headers?: Record<string, string>;
  }) => Promise<ApiCallResult<T>>;
}

function makeKey() {
  return `web-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function WithdrawalsPanel({ session, callApi }: Props) {
  const [branches, setBranches] = useState<Branch[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [encounters, setEncounters] = useState<Encounter[]>([]);
  const [withdrawals, setWithdrawals] = useState<Withdrawal[]>([]);
  const [loading, setLoading] = useState(false);

  const [branchId, setBranchId] = useState('');
  const [cabinetId, setCabinetId] = useState('');
  const [encounterId, setEncounterId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [idempotencyKey, setIdempotencyKey] = useState(makeKey);
  const [fefoInfo, setFefoInfo] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const [simulateBillingFailure, setSimulateBillingFailure] = useState(false);
  const [usedOverride, setUsedOverride] = useState<Record<string, number>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    const [bRes, lotRes, encRes, wRes] = await Promise.all([
      callApi<Branch[]>({ path: '/branches' }),
      callApi<Batch[]>({ path: '/erp/batches' }),
      callApi<Encounter[]>({ path: '/crm/encounters?status=ACTIVO' }),
      callApi<Withdrawal[]>({ path: '/withdrawals' }),
    ]);

    if (bRes.ok && bRes.data) {
      setBranches(bRes.data);
      const firstBranch = bRes.data[0];
      if (firstBranch && !branchId) {
        setBranchId(firstBranch.id);
        setCabinetId(firstBranch.cabinets[0]?.id ?? '');
      }
    }
    if (lotRes.ok && lotRes.data) {
      setBatches(lotRes.data);
      if (!batchId && lotRes.data.length > 0) {
        const firstAvail = lotRes.data.find((l) => l.status === 'DISPONIBLE') ?? lotRes.data[0];
        setBatchId(firstAvail.id);
      }
    }
    if (encRes.ok && encRes.data) setEncounters(encRes.data);
    if (wRes.ok && wRes.data) setWithdrawals(wRes.data);
    setLoading(false);
  }, [branchId, batchId, callApi]);

  useEffect(() => {
    void loadData();
  }, [session.user.id, loadData]);

  const selectedBranch = branches.find((b) => b.id === branchId);
  const visibleBatches = batches.filter((b) => !branchId || b.branchId === branchId);
  const visibleEncounters = encounters.filter((e) => !branchId || e.branchId === branchId);

  async function checkFefoSuggestion() {
    const selectedBatch = batches.find((b) => b.id === batchId);
    if (!selectedBatch || !branchId) return;
    const res = await callApi<{
      recommendedPrimaryBatchId: string | null;
      totalAllocated: number;
      shortfall: number;
      allocations: Array<{ batchNumber: string; quantityToTake: number; expiresAt: string }>;
    }>({
      path: `/erp/batches/fefo-suggestion?productId=${selectedBatch.productId}&branchId=${branchId}&qty=${quantity}`,
    });
    if (res.ok && res.data) {
      if (res.data.allocations.length === 0) {
        setFefoInfo('Sin stock elegible disponible para este producto.');
      } else {
        const top = res.data.allocations[0];
        setFefoInfo(
          `Sugerencia FEFO: lote ${top.batchNumber} (vence ${new Date(top.expiresAt).toLocaleDateString()}) · asignable: ${res.data.totalAllocated} u.`,
        );
      }
    }
  }

  async function handleCreateWithdrawal(reuseCurrentKey: boolean) {
    setFeedback(null);
    const keyToUse = reuseCurrentKey ? idempotencyKey : makeKey();
    if (!reuseCurrentKey) setIdempotencyKey(keyToUse);

    const res = await callApi<{
      data?: Withdrawal;
      ruleTriggered?: string | null;
      approvalRequestId?: string | null;
      idempotentReplay?: boolean;
    }>({
      method: 'POST',
      path: '/withdrawals',
      headers: { 'Idempotency-Key': keyToUse },
      body: {
        branchId,
        cabinetId,
        ...(encounterId ? { encounterId } : {}),
        origin: 'WEB',
        items: [{ batchId, quantity }],
      },
    });

    if (res.ok && res.data) {
      const replayTag = res.data.idempotentReplay ? ' [REPLAY IDEMPOTENTE: no duplicó stock]' : '';
      const r1Tag =
        res.data.ruleTriggered === 'R1'
          ? ` · Regla R1 disparada (aprobación ${res.data.approvalRequestId})`
          : '';
      setFeedback({
        ok: true,
        text: `Retiro ${res.data.data?.code ?? ''} procesado (${res.status})${replayTag}${r1Tag}`,
      });
      await loadData();
    } else {
      setFeedback({
        ok: false,
        text: `HTTP ${res.status} (${res.error?.code ?? 'ERROR'}): ${res.error?.message ?? 'Operación rechazada'}`,
      });
    }
  }

  async function handleLinkEncounter(wId: string) {
    const targetEnc = visibleEncounters[0];
    if (!targetEnc) {
      setFeedback({ ok: false, text: 'No hay expedientes activos en esta sede para vincular.' });
      return;
    }
    const res = await callApi({
      method: 'PATCH',
      path: `/withdrawals/${wId}/link-encounter`,
      body: { encounterId: targetEnc.id },
    });
    setFeedback(
      res.ok
        ? { ok: true, text: `Retiro vinculado al expediente ${targetEnc.code}.` }
        : { ok: false, text: `HTTP ${res.status}: ${res.error?.message}` },
    );
    await loadData();
  }

  async function handleClose(w: Withdrawal) {
    const firstItem = w.items[0];
    const used = firstItem ? (usedOverride[w.id] ?? firstItem.quantityRequested) : 0;
    const res = await callApi({
      method: 'POST',
      path: `/withdrawals/${w.id}/close`,
      body: firstItem ? { usages: [{ withdrawalItemId: firstItem.id, quantityUsed: used }] } : {},
    });
    setFeedback(
      res.ok
        ? {
            ok: true,
            text: `Retiro ${w.code} cerrado (usado: ${used} u., sobrante devuelto al lote).`,
          }
        : { ok: false, text: `HTTP ${res.status}: ${res.error?.message}` },
    );
    await loadData();
  }

  async function handleBill(w: Withdrawal) {
    const res = await callApi<{ invoiceNumber?: string; totalUsd?: string }>({
      method: 'POST',
      path: `/billing/invoices/from-withdrawal/${w.id}`,
      body: { simulateFailure: simulateBillingFailure },
    });
    if (res.ok && res.data) {
      setFeedback({
        ok: true,
        text: `Factura ${res.data.invoiceNumber} emitida por $${res.data.totalUsd} USD.`,
      });
    } else {
      setFeedback({
        ok: false,
        text: `HTTP ${res.status} (${res.error?.code}): ${res.error?.message}`,
      });
    }
    await loadData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#10242d]">
            Retiros controlados, FEFO y facturación
          </h2>
          <p className="text-sm text-[#4f6670]">
            Prueba retiros con bloqueo <code className="font-mono-code">FOR UPDATE</code>, clave
            idempotente, Regla R1 (sin expediente), Regla R2 (lote vencido) y compensación{' '}
            <code className="font-mono-code">BillingFailed</code>.
          </p>
        </div>
        <button
          onClick={() => void loadData()}
          className="inline-flex items-center gap-1.5 rounded-md border border-[#dde5e9] bg-white px-3 py-1.5 text-sm font-medium text-[#10242d] hover:bg-slate-50"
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

      {/* Formulario de retiro */}
      <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
        <h3 className="mb-4 text-sm font-semibold text-[#10242d]">
          Nuevo retiro controlado (roles permitidos: ENFERMERIA, MEDICO, FARMACIA)
        </h3>

        <div className="grid gap-4 md:grid-cols-3">
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#4f6670]">Sede</span>
            <select
              value={branchId}
              onChange={(e) => {
                const nextId = e.target.value;
                setBranchId(nextId);
                const br = branches.find((b) => b.id === nextId);
                setCabinetId(br?.cabinets[0]?.id ?? '');
              }}
              className="w-full rounded-md border border-[#dde5e9] bg-white px-3 py-2 text-sm"
            >
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.code} — {b.name}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#4f6670]">Gabinete</span>
            <select
              value={cabinetId}
              onChange={(e) => setCabinetId(e.target.value)}
              className="w-full rounded-md border border-[#dde5e9] bg-white px-3 py-2 text-sm"
            >
              {(selectedBranch?.cabinets ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.code} ({c.status}
                  {c.isLocked ? ' · BLOQUEADO' : ''})
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#4f6670]">
              Expediente activo (dejar vacío para probar Regla R1)
            </span>
            <select
              value={encounterId}
              onChange={(e) => setEncounterId(e.target.value)}
              className="w-full rounded-md border border-[#dde5e9] bg-white px-3 py-2 text-sm"
            >
              <option value="">Sin expediente (dispara Regla R1 + aprobación)</option>
              {visibleEncounters.map((enc) => (
                <option key={enc.id} value={enc.id}>
                  {enc.code} — {enc.patient.fullName}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm md:col-span-2">
            <span className="mb-1 block font-medium text-[#4f6670]">
              Lote (puedes elegir un lote VENCIDO o CUARENTENA para probar Regla R2 → 422)
            </span>
            <select
              value={batchId}
              onChange={(e) => {
                setBatchId(e.target.value);
                setFefoInfo(null);
              }}
              className="w-full rounded-md border border-[#dde5e9] bg-white px-3 py-2 text-sm font-mono-code"
            >
              {visibleBatches.map((lot) => (
                <option key={lot.id} value={lot.id}>
                  [{lot.status}] {lot.batchNumber} | {lot.product.name} | disp: {lot.quantityAvailable} |
                  vence: {new Date(lot.expiresAt).toLocaleDateString()}
                </option>
              ))}
            </select>
          </label>

          <label className="block text-sm">
            <span className="mb-1 block font-medium text-[#4f6670]">Cantidad</span>
            <input
              type="number"
              min={1}
              value={quantity}
              onChange={(e) => setQuantity(Math.max(1, Number(e.target.value) || 1))}
              className="w-full rounded-md border border-[#dde5e9] px-3 py-2 text-sm"
            />
          </label>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-3 border-t border-[#dde5e9] pt-4">
          <div className="flex items-center gap-2 text-xs text-[#4f6670]">
            <span>Idempotency-Key:</span>
            <code className="rounded bg-slate-100 px-2 py-1 font-mono-code text-[#10242d]">
              {idempotencyKey}
            </code>
          </div>

          <div className="ml-auto flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void checkFefoSuggestion()}
              className="rounded-md border border-[#dde5e9] bg-white px-3 py-2 text-sm font-medium text-[#10242d] hover:bg-slate-50"
            >
              Consultar FEFO
            </button>
            <button
              type="button"
              onClick={() => void handleCreateWithdrawal(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#0e6f73] bg-white px-3 py-2 text-sm font-medium text-[#0e6f73] hover:bg-teal-50"
            >
              <Repeat className="h-4 w-4" />
              Reenviar misma clave
            </button>
            <button
              type="button"
              onClick={() => void handleCreateWithdrawal(false)}
              className="rounded-md bg-[#0e6f73] px-4 py-2 text-sm font-medium text-white hover:bg-[#0a595c]"
            >
              Registrar retiro
            </button>
          </div>
        </div>

        {fefoInfo && (
          <p className="mt-3 rounded border border-teal-200 bg-teal-50 px-3 py-2 text-xs text-teal-900">
            {fefoInfo}
          </p>
        )}
      </section>

      {/* Tabla de retiros y acciones de cierre/facturación */}
      <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-[#10242d]">
            Retiros registrados ({withdrawals.length})
          </h3>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-[#4f6670]">
            <input
              type="checkbox"
              checked={simulateBillingFailure}
              onChange={(e) => setSimulateBillingFailure(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#be2b35]"
            />
            Simular fallo al facturar (dispara compensación BillingFailed → 503)
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#dde5e9] text-xs text-[#4f6670]">
                <th className="py-2 pr-3 font-medium">Código</th>
                <th className="py-2 pr-3 font-medium">Estado</th>
                <th className="py-2 pr-3 font-medium">Expediente</th>
                <th className="py-2 pr-3 font-medium">Ítem / Lote</th>
                <th className="py-2 pr-3 font-medium">FEFO</th>
                <th className="py-2 font-medium">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef2f4]">
              {withdrawals.slice(0, 15).map((w) => {
                const item = w.items[0];
                return (
                  <tr key={w.id} className="align-middle">
                    <td className="py-2.5 pr-3 font-mono-code text-xs">
                      <div className="font-medium text-[#10242d]">{w.code}</div>
                      <div className="text-[#4f6670]">
                        {w.branch.code} / {w.cabinet.code}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge value={w.status} />
                    </td>
                    <td className="py-2.5 pr-3 text-xs">
                      {w.encounter ? (
                        <div>
                          <div className="font-mono-code font-medium">{w.encounter.code}</div>
                          <div className="text-[#4f6670]">{w.encounter.patient.fullName}</div>
                        </div>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700">
                          <ShieldAlert className="h-3.5 w-3.5" /> Sin expediente (R1)
                        </span>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-xs">
                      {item ? (
                        <div>
                          <div>{item.product.name}</div>
                          <div className="font-mono-code text-[#4f6670]">
                            {item.batch.batchNumber} · ped: {item.quantityRequested} / usado:{' '}
                            {item.quantityUsed} / dev: {item.quantityReturned}
                          </div>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-xs">
                      {w.fefoCompliant ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700">
                          <CheckCircle2 className="h-3.5 w-3.5" /> Sí
                        </span>
                      ) : (
                        <span className="text-amber-700">No</span>
                      )}
                    </td>
                    <td className="py-2.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {w.status === 'PENDIENTE_EXPEDIENTE' && (
                          <button
                            onClick={() => void handleLinkEncounter(w.id)}
                            className="rounded border border-sky-300 bg-sky-50 px-2 py-1 text-xs font-medium text-sky-900 hover:bg-sky-100"
                          >
                            Vincular exp.
                          </button>
                        )}
                        {w.status === 'VINCULADO' && item && (
                          <>
                            <input
                              type="number"
                              min={0}
                              max={item.quantityRequested}
                              value={usedOverride[w.id] ?? item.quantityRequested}
                              onChange={(e) =>
                                setUsedOverride((prev) => ({
                                  ...prev,
                                  [w.id]: Math.max(
                                    0,
                                    Math.min(item.quantityRequested, Number(e.target.value) || 0),
                                  ),
                                }))
                              }
                              title="Cantidad usada real"
                              className="w-14 rounded border border-[#dde5e9] px-1.5 py-1 text-xs font-mono-code"
                            />
                            <button
                              onClick={() => void handleClose(w)}
                              className="rounded border border-teal-300 bg-teal-50 px-2 py-1 text-xs font-medium text-teal-900 hover:bg-teal-100"
                            >
                              Cerrar retiro
                            </button>
                          </>
                        )}
                        {(w.status === 'CERRADO' || w.status === 'PENDIENTE_CONCILIACION') && (
                          <button
                            onClick={() => void handleBill(w)}
                            className="inline-flex items-center gap-1 rounded bg-[#0e6f73] px-2.5 py-1 text-xs font-medium text-white hover:bg-[#0a595c]"
                          >
                            <Receipt className="h-3.5 w-3.5" />
                            Facturar (rol FACTURACION)
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {withdrawals.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-6 text-center text-sm text-[#4f6670]">
                    Sin retiros registrados para esta vista.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
