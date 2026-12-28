'use client';

import { useCallback, useEffect, useState } from 'react';
import { Radio, Thermometer, WifiOff, Lock, Unlock, RefreshCw } from 'lucide-react';
import { API_BASE_URL, ApiCallResult, AuthSession } from '@/lib/api';
import { StatusBadge } from './StatusBadge';

interface IotDevice {
  id: string;
  deviceId: string;
  deviceType: string;
  status: string;
  firmwareVersion: string;
  lastSeenAt: string | null;
  branch: { id: string; code: string };
  cabinet: { id: string; code: string; name: string; status: string; isLocked: boolean };
}

interface IotAlert {
  id: string;
  ruleCode: string;
  eventType: string;
  severity: string;
  message: string;
  latencyMs: number | null;
  createdAt: string;
  branch: { code: string };
  cabinet: { code: string };
}

interface LiveSseItem {
  id: string;
  eventType: string;
  severity: string;
  message: string;
  timestamp: string;
}

interface Props {
  session: AuthSession;
  callApi: <T = unknown>(params: {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
    path: string;
    body?: unknown;
  }) => Promise<ApiCallResult<T>>;
}

export function IotPanel({ session, callApi }: Props) {
  const [devices, setDevices] = useState<IotDevice[]>([]);
  const [alerts, setAlerts] = useState<IotAlert[]>([]);
  const [sseConnected, setSseConnected] = useState(false);
  const [liveEvents, setLiveEvents] = useState<LiveSseItem[]>([]);
  const [tempValue, setTempValue] = useState(14.5);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    const [dRes, aRes] = await Promise.all([
      callApi<IotDevice[]>({ path: '/iot/devices' }),
      callApi<IotAlert[]>({ path: '/iot/alerts' }),
    ]);
    if (dRes.ok && dRes.data) setDevices(dRes.data);
    if (aRes.ok && aRes.data) setAlerts(aRes.data);
    setLoading(false);
  }, [callApi]);

  useEffect(() => {
    void loadData();
  }, [session.user.id, loadData]);

  // Conexión en tiempo real SSE por sede autorizada
  useEffect(() => {
    const url = `${API_BASE_URL}/iot/stream?access_token=${encodeURIComponent(session.accessToken)}`;
    const es = new EventSource(url);

    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const handleEvent = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as {
          eventType?: string;
          severity?: string;
          message?: string;
          timestamp?: string;
        };
        setLiveEvents((prev) => [
          {
            id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            eventType: parsed.eventType ?? ev.type,
            severity: parsed.severity ?? 'INFO',
            message: parsed.message ?? ev.data,
            timestamp: parsed.timestamp ?? new Date().toISOString(),
          },
          ...prev.slice(0, 14),
        ]);
      } catch {
        // ignorar
      }
    };

    es.addEventListener('TemperatureOutOfRange', handleEvent);
    es.addEventListener('DeviceOffline', handleEvent);
    es.onmessage = handleEvent;

    return () => {
      es.close();
      setSseConnected(false);
    };
  }, [session.accessToken]);

  const tempDevice =
    devices.find((d) => d.deviceType === 'TEMP_HUMIDITY') ?? devices[0];

  async function triggerTempAlert() {
    if (!tempDevice) return;
    setFeedback(null);
    const res = await callApi<{
      ruleTriggered: string | null;
      quarantinedBatches: string[];
      replenishmentAlertsCreated: number;
    }>({
      method: 'POST',
      path: '/iot/events/temperature',
      body: {
        msgId: `ui-temp-${Date.now()}`,
        deviceId: tempDevice.deviceId,
        valorC: tempValue,
        humedadPct: 65,
        ts: new Date().toISOString(),
      },
    });
    if (res.ok && res.data) {
      setFeedback({
        ok: true,
        text: `Telemetría ${tempValue} °C procesada · Regla: ${res.data.ruleTriggered ?? 'En rango'} · Lotes en cuarentena: ${res.data.quarantinedBatches.length} · Alertas SCM creadas: ${res.data.replenishmentAlertsCreated}`,
      });
      await loadData();
    } else {
      setFeedback({ ok: false, text: `HTTP ${res.status} (${res.error?.code}): ${res.error?.message}` });
    }
  }

  async function triggerOffline() {
    if (!tempDevice) return;
    setFeedback(null);
    const res = await callApi({
      method: 'POST',
      path: '/iot/events/offline',
      body: {
        msgId: `ui-off-${Date.now()}`,
        deviceId: tempDevice.deviceId,
        reason: 'Simulación corte de red desde consola web',
        ts: new Date().toISOString(),
      },
    });
    setFeedback(
      res.ok
        ? { ok: true, text: `Evento DeviceOffline (R4) aplicado a ${tempDevice.deviceId}.` }
        : { ok: false, text: `HTTP ${res.status}: ${res.error?.message}` },
    );
    await loadData();
  }

  async function sendLock(cabinetId: string, accion: 'bloquear' | 'desbloquear') {
    setFeedback(null);
    const res = await callApi<{ topic: string }>({
      method: 'POST',
      path: '/iot/commands/lock',
      body: {
        cabinetId,
        accion,
        motivo: `Comando ${accion} ejecutado desde consola de pruebas`,
      },
    });
    setFeedback(
      res.ok
        ? { ok: true, text: `Comando ${accion} encolado hacia tópico MQTT ${res.data?.topic} (QoS 1).` }
        : { ok: false, text: `HTTP ${res.status}: ${res.error?.message}` },
    );
    await loadData();
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[#10242d]">
            Subsistema IoT en vivo (SSE, R3 Cuarentena, R4 Offline y cmd/bloqueo)
          </h2>
          <p className="text-sm text-[#4f6670]">
            Simula eventos IoT para comprobar el disparo automático de cuarentena en ERP, reposición
            en SCM y alertas en tiempo real vía SSE.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium ${
              sseConnected
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-amber-200 bg-amber-50 text-amber-800'
            }`}
          >
            <Radio className="h-3.5 w-3.5" />
            SSE {sseConnected ? 'conectado' : 'reconectando'}
          </span>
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

      {/* Panel de simulación IoT */}
      <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-[#10242d]">
          Simulador rápido de eventos IoT (roles FARMACIA, GERENCIA o ADMIN_TI)
        </h3>
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block text-xs font-medium text-[#4f6670]">
              Temperatura (°C · rango clínico 2–8 °C)
            </span>
            <input
              type="number"
              step="0.5"
              value={tempValue}
              onChange={(e) => setTempValue(Number(e.target.value))}
              className="w-32 rounded-md border border-[#dde5e9] px-3 py-2 text-sm font-mono-code"
            />
          </label>
          <button
            onClick={() => void triggerTempAlert()}
            disabled={!tempDevice}
            className="inline-flex items-center gap-1.5 rounded-md bg-[#be2b35] px-4 py-2 text-sm font-medium text-white hover:bg-rose-800 disabled:opacity-50"
          >
            <Thermometer className="h-4 w-4" />
            Inyectar lectura térmica (R3)
          </button>
          <button
            onClick={() => void triggerOffline()}
            disabled={!tempDevice}
            className="inline-flex items-center gap-1.5 rounded-md border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100 disabled:opacity-50"
          >
            <WifiOff className="h-4 w-4" />
            Simular DeviceOffline (R4)
          </button>
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Stream SSE en tiempo real */}
        <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-[#10242d]">
            Flujo en vivo SSE ({liveEvents.length})
          </h3>
          <div className="space-y-2">
            {liveEvents.map((ev) => (
              <div
                key={ev.id}
                className="rounded-md border border-rose-200 bg-rose-50/50 px-3 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <StatusBadge value={ev.eventType} />
                  <span className="font-mono-code text-[#4f6670]">
                    {new Date(ev.timestamp).toLocaleTimeString()}
                  </span>
                </div>
                <p className="mt-1 text-[#10242d]">{ev.message}</p>
              </div>
            ))}
            {liveEvents.length === 0 && (
              <p className="text-sm text-[#4f6670]">
                Esperando eventos SSE en vivo. Presiona &ldquo;Inyectar lectura térmica (R3)&rdquo;
                para verlo llegar instantáneamente.
              </p>
            )}
          </div>
        </section>

        {/* Dispositivos y bloqueo de gabinete */}
        <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
          <h3 className="mb-3 text-sm font-semibold text-[#10242d]">
            Dispositivos y gabinetes ({devices.length})
          </h3>
          <div className="space-y-2.5">
            {devices.map((d) => (
              <div
                key={d.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#eef2f4] px-3 py-2.5 text-xs"
              >
                <div>
                  <div className="font-mono-code font-medium text-[#10242d]">{d.deviceId}</div>
                  <div className="text-[#4f6670]">
                    {d.branch.code} / {d.cabinet.code} · {d.deviceType} · fw {d.firmwareVersion}
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <StatusBadge value={d.status} />
                  <button
                    onClick={() =>
                      void sendLock(d.cabinet.id, d.cabinet.isLocked ? 'desbloquear' : 'bloquear')
                    }
                    className="inline-flex items-center gap-1 rounded border border-[#dde5e9] px-2 py-1 text-xs font-medium hover:bg-slate-50"
                  >
                    {d.cabinet.isLocked ? (
                      <>
                        <Unlock className="h-3.5 w-3.5" /> Desbloquear
                      </>
                    ) : (
                      <>
                        <Lock className="h-3.5 w-3.5" /> Bloquear
                      </>
                    )}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Historial de alertas IoT */}
      <section className="rounded-lg border border-[#dde5e9] bg-white p-5">
        <h3 className="mb-3 text-sm font-semibold text-[#10242d]">
          Alertas IoT persistidas ({alerts.length})
        </h3>
        <div className="space-y-2">
          {alerts.slice(0, 8).map((a) => (
            <div
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#eef2f4] px-3 py-2 text-xs"
            >
              <div>
                <span className="mr-2 font-mono-code font-semibold text-[#10242d]">
                  [{a.ruleCode}]
                </span>
                <span>{a.message}</span>
              </div>
              <div className="flex items-center gap-2">
                {a.latencyMs !== null && (
                  <span className="font-mono-code text-[#4f6670]">{a.latencyMs} ms</span>
                )}
                <StatusBadge value={a.severity} />
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
