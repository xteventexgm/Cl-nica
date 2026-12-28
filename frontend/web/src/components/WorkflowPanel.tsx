'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw, Check, X, ClockAlert } from 'lucide-react';
import { ApiCallResult, AuthSession } from '@/lib/api';
import { StatusBadge } from './StatusBadge';

interface ApprovalRequest {
  id: string;
  type: string;
  resourceType: string;
  resourceId: string;
  assignedRole: string;
  status: string;
  reason: string;
  amountUsd: string | null;
  escalateAt: string;
  createdAt: string;
  branch: { code: string };
  requestedBy: { id: string; fullName: string; role: string };
  decidedBy?: { id: string; fullName: string; role: string } | null;
}

interface Props {
  session: AuthSession;
  callApi: <T = unknown>(params: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
  }) => Promise<ApiCallResult<T>>;
}

export function WorkflowPanel({ session, callApi }: Props) {
  const [approvals, setApprovals] = useState<ApprovalRequest[]>([]);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const res = await callApi<ApprovalRequest[]>({ path: '/workflow/approvals' });
    if (res.ok && res.data) setApprovals(res.data);
    else setApprovals([]);
    setLoading(false);
  }, [callApi]);

  useEffect(() => {
    void loadData();
  }, [session.user.id, loadData]);

  async function decide(id: string, action: 'approve' | 'reject') {
    setFeedback(null);
    const res = await callApi({
      method: 'POST',
      path: `/workflow/approvals/${id}/${action}`,
      body: { notes: `Decisión ${action} desde consola de pruebas (${session.user.role})` },
    });
    setFeedback(
      res.ok
        ? { ok: true, text: `Solicitud ${action === 'approve' ? 'aprobada' : 'rechazada'} correctamente.` }
        : { ok: false, text: `HTTP ${res.status} (${res.error?.code}): ${res.error?.message}` },
    );
    await loadData();
  }

  async function escalateOverdue() {
    setFeedback(null);
    const res = await callApi<{ escalatedCount: number }>({
      method: 'POST',
      path: '/workflow/approvals/escalate-overdue',
    });
    setFeedback(
      res.ok
        ? {
            ok: true,
            text: `Barrido F2 completado: ${res.data?.escalatedCount ?? 0} aprobación(es) escaladas a GERENCIA.`,
          }
        : { ok: false, text: `HTTP ${res.status} (${res.error?.code}): ${res.error?.message}` },
    );
    await loadData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#10242d]">
            Aprobaciones y Segregación de Funciones (SoD)
          </h2>
          <p className="text-sm text-[#4f6670]">
            Intenta aprobar una solicitud creada por el mismo usuario para verificar el bloqueo{' '}
            <code className="font-mono-code">403 SEGREGATION_OF_DUTIES_VIOLATION</code>.
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => void escalateOverdue()}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-medium text-amber-900 hover:bg-amber-100"
          >
            <ClockAlert className="h-4 w-4" />
            Escalar vencidas (F2)
          </button>
          <button
            onClick={() => void loadData()}
            className="inline-flex items-center gap-1.5 rounded-md border border-[#dde5e9] bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Actualizar
          </button>
        </div>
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

      <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-[#dde5e9] text-xs text-[#4f6670]">
                <th className="py-2 pr-3 font-medium">Tipo / Motivo</th>
                <th className="py-2 pr-3 font-medium">Solicitado por</th>
                <th className="py-2 pr-3 font-medium">Rol asignado</th>
                <th className="py-2 pr-3 font-medium">Estado</th>
                <th className="py-2 font-medium">Decisión</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#eef2f4]">
              {approvals.map((a) => {
                const isSelf = a.requestedBy.id === session.user.id;
                const open = a.status === 'PENDIENTE' || a.status === 'ESCALADA';
                return (
                  <tr key={a.id}>
                    <td className="py-2.5 pr-3 text-xs">
                      <div className="font-mono-code font-semibold text-[#10242d]">
                        {a.type} · {a.branch.code}
                      </div>
                      <div className="text-[#4f6670]">{a.reason}</div>
                    </td>
                    <td className="py-2.5 pr-3 text-xs">
                      <div>{a.requestedBy.fullName}</div>
                      <div className="font-mono-code text-[#4f6670]">
                        {a.requestedBy.role}
                        {isSelf ? ' (Tú)' : ''}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono-code text-xs">{a.assignedRole}</td>
                    <td className="py-2.5 pr-3">
                      <StatusBadge value={a.status} />
                    </td>
                    <td className="py-2.5">
                      {open ? (
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            onClick={() => void decide(a.id, 'approve')}
                            className="inline-flex items-center gap-1 rounded bg-emerald-700 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-800"
                          >
                            <Check className="h-3.5 w-3.5" />
                            Aprobar{isSelf ? ' (probar 403 SoD)' : ''}
                          </button>
                          <button
                            onClick={() => void decide(a.id, 'reject')}
                            className="inline-flex items-center gap-1 rounded border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-medium text-rose-900 hover:bg-rose-100"
                          >
                            <X className="h-3.5 w-3.5" />
                            Rechazar
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs text-[#4f6670]">
                          Por {a.decidedBy?.fullName ?? '—'}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {approvals.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-6 text-center text-sm text-[#4f6670]">
                    No hay solicitudes de aprobación registradas aún.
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
