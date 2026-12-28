'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  ClipboardCheck,
  Package,
  Radio,
  Shield,
  Terminal,
} from 'lucide-react';
import {
  API_BASE_URL,
  ApiCallResult,
  apiRequest,
  AuthSession,
  HttpTraceEntry,
  SEED_USERS,
} from '@/lib/api';
import { AnalyticsAiPanel } from './AnalyticsAiPanel';
import { InventoryCrmPanel } from './InventoryCrmPanel';
import { IotPanel } from './IotPanel';
import { StatusBadge } from './StatusBadge';
import { WithdrawalsPanel } from './WithdrawalsPanel';
import { WorkflowPanel } from './WorkflowPanel';

type TabId = 'withdrawals' | 'inventory' | 'workflow' | 'iot' | 'analytics';

const NAV_ITEMS: Array<{ id: TabId; label: string; icon: typeof Package }> = [
  { id: 'withdrawals', label: 'Retiros y cobro', icon: Shield },
  { id: 'inventory', label: 'Inventario FEFO y CRM', icon: Package },
  { id: 'workflow', label: 'Aprobaciones SoD', icon: ClipboardCheck },
  { id: 'iot', label: 'IoT en vivo (SSE)', icon: Radio },
  { id: 'analytics', label: 'KPIs, IA y auditoría', icon: BarChart3 },
];

export function SigTestConsole() {
  const [activeTab, setActiveTab] = useState<TabId>('withdrawals');
  const [selectedEmail, setSelectedEmail] = useState(SEED_USERS[0].email);
  const [session, setSession] = useState<AuthSession | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);
  const [health, setHealth] = useState<{
    status: string;
    dependencies?: Record<string, { status: string; latencyMs: number }>;
  } | null>(null);
  const [traces, setTraces] = useState<HttpTraceEntry[]>([]);
  const [showInspector, setShowInspector] = useState(true);

  const pushTrace = useCallback((entry: HttpTraceEntry) => {
    setTraces((prev) => [entry, ...prev.slice(0, 9)]);
  }, []);

  const checkHealth = useCallback(async () => {
    const res = await apiRequest<{
      status: string;
      dependencies?: Record<string, { status: string; latencyMs: number }>;
    }>({ path: '/health/ready' });
    pushTrace(res.trace);
    if (res.ok && res.data) {
      setHealth(res.data);
    } else {
      setHealth({ status: 'down' });
    }
  }, [pushTrace]);

  const loginAs = useCallback(
    async (email: string) => {
      setAuthError(null);
      const res = await apiRequest<AuthSession>({
        method: 'POST',
        path: '/auth/dev-token',
        body: { email },
      });
      pushTrace(res.trace);
      if (res.ok && res.data) {
        setSession(res.data);
        setSelectedEmail(email);
      } else {
        setSession(null);
        setAuthError(res.error?.message || 'No se pudo autenticar contra el backend.');
      }
    },
    [pushTrace],
  );

  useEffect(() => {
    void checkHealth();
    void loginAs(SEED_USERS[0].email);
  }, [checkHealth, loginAs]);

  const callApi = useCallback(
    async <T = unknown,>(params: {
      method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
      path: string;
      body?: unknown;
      headers?: Record<string, string>;
    }): Promise<ApiCallResult<T>> => {
      const res = await apiRequest<T>({
        ...params,
        token: session?.accessToken,
      });
      pushTrace(res.trace);
      return res;
    },
    [session?.accessToken, pushTrace],
  );

  return (
    <div className="flex min-h-screen flex-col">
      {/* Barra superior clínica */}
      <header className="sticky top-0 z-20 border-b border-[#dde5e9] bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-3">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-[#0e6f73] text-sm font-bold text-white">
              SL
            </div>
            <div>
              <h1 className="text-sm font-semibold text-[#10242d]">
                Clínica Santa Lucía — Consola de Pruebas SIG
              </h1>
              <p className="font-mono-code text-[11px] text-[#4f6670]">{API_BASE_URL}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Estado /health/ready */}
            <button
              onClick={() => void checkHealth()}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#dde5e9] px-2.5 py-1.5 text-xs hover:bg-slate-50"
              title="Revalidar /api/v1/health/ready"
            >
              <Activity className="h-3.5 w-3.5 text-[#0e6f73]" />
              <span className="text-[#4f6670]">Backend:</span>
              <StatusBadge value={health?.status ?? 'checking'} />
            </button>

            {/* Selector rápido de rol/usuario (dev-token) */}
            <label className="flex items-center gap-2 text-xs">
              <span className="font-medium text-[#4f6670]">Usuario activo:</span>
              <select
                value={selectedEmail}
                onChange={(e) => void loginAs(e.target.value)}
                className="rounded-md border border-[#0e6f73] bg-teal-50/40 px-2.5 py-1.5 text-xs font-medium text-[#10242d]"
              >
                {SEED_USERS.map((u) => (
                  <option key={u.email} value={u.email}>
                    [{u.role}] {u.label} ({u.scope})
                  </option>
                ))}
              </select>
            </label>

            <button
              onClick={() => setShowInspector((s) => !s)}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-xs font-medium ${
                showInspector
                  ? 'border-[#0e6f73] bg-[#0e6f73] text-white'
                  : 'border-[#dde5e9] bg-white text-[#10242d]'
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Inspector HTTP ({traces.length})
            </button>
          </div>
        </div>
      </header>

      {/* Cuerpo principal */}
      <div className="mx-auto flex w-full max-w-7xl flex-1 flex-col gap-6 px-4 py-6 lg:flex-row">
        {/* Navegación lateral */}
        <aside className="w-full shrink-0 lg:w-56">
          <nav className="flex flex-row gap-1 overflow-x-auto lg:flex-col">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveTab(item.id)}
                  className={`flex items-center gap-2.5 whitespace-nowrap rounded-md px-3 py-2 text-left text-sm font-medium transition-colors ${
                    active
                      ? 'bg-[#0e6f73] text-white'
                      : 'text-[#4f6670] hover:bg-white hover:text-[#10242d]'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  {item.label}
                </button>
              );
            })}
          </nav>

          {session && (
            <div className="mt-4 hidden rounded-lg border border-[#dde5e9] bg-white p-3 text-xs lg:block">
              <div className="font-semibold text-[#10242d]">{session.user.fullName}</div>
              <div className="mt-1 font-mono-code text-[#0e6f73]">{session.user.role}</div>
              <div className="mt-2 text-[#4f6670]">
                Sedes:{' '}
                {session.user.isGlobalScope
                  ? 'Global (todas)'
                  : session.user.branches.map((b) => b.code).join(', ')}
              </div>
              {health?.dependencies && (
                <div className="mt-3 space-y-1 border-t border-[#eef2f4] pt-2">
                  <div className="font-medium text-[#4f6670]">Dependencias</div>
                  {Object.entries(health.dependencies).map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between font-mono-code text-[11px]">
                      <span>{k}</span>
                      <span className={v.status === 'up' ? 'text-emerald-700' : 'text-amber-700'}>
                        {v.status} ({v.latencyMs}ms)
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </aside>

        {/* Área activa */}
        <main className="min-w-0 flex-1 space-y-6">
          {authError && (
            <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
              <div className="font-semibold">Backend no disponible</div>
              <p className="mt-1">{authError}</p>
              <button
                onClick={() => void loginAs(selectedEmail)}
                className="mt-3 rounded-md bg-rose-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-rose-800"
              >
                Reintentar conexión
              </button>
            </div>
          )}

          {session && (
            <>
              {activeTab === 'withdrawals' && (
                <WithdrawalsPanel session={session} callApi={callApi} />
              )}
              {activeTab === 'inventory' && (
                <InventoryCrmPanel session={session} callApi={callApi} />
              )}
              {activeTab === 'workflow' && <WorkflowPanel session={session} callApi={callApi} />}
              {activeTab === 'iot' && <IotPanel session={session} callApi={callApi} />}
              {activeTab === 'analytics' && (
                <AnalyticsAiPanel session={session} callApi={callApi} />
              )}
            </>
          )}

          {/* Inspector HTTP en tiempo real */}
          {showInspector && (
            <section className="rounded-lg border border-[#dde5e9] bg-[#10242d] p-4 text-slate-100">
              <div className="mb-2 flex items-center justify-between">
                <span className="font-mono-code text-xs font-semibold text-teal-300">
                  Inspector HTTP en vivo (últimas {traces.length} llamadas al backend)
                </span>
                <button
                  onClick={() => setTraces([])}
                  className="text-xs text-slate-400 hover:text-white"
                >
                  Limpiar
                </button>
              </div>
              <div className="space-y-1.5 font-mono-code text-xs">
                {traces.map((t) => (
                  <details key={t.id} className="rounded bg-slate-900/70 px-3 py-1.5">
                    <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[11px] font-semibold ${
                            t.ok
                              ? 'bg-emerald-900/80 text-emerald-300'
                              : 'bg-rose-900/80 text-rose-200'
                          }`}
                        >
                          {t.status || 'ERR'}
                        </span>
                        <span className="text-teal-300">{t.method}</span>
                        <span className="text-slate-100">{t.path}</span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {t.durationMs}ms · {t.timestamp}
                        {t.traceId ? ` · trace:${t.traceId.slice(0, 10)}` : ''}
                      </span>
                    </summary>
                    <pre className="mt-2 max-h-48 overflow-auto border-t border-slate-700 pt-2 text-[11px] text-slate-200">
                      {JSON.stringify(t.responsePreview, null, 2)}
                    </pre>
                  </details>
                ))}
                {traces.length === 0 && (
                  <p className="text-slate-400">Sin llamadas registradas todavía.</p>
                )}
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
