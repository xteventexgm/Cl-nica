export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api/v1';

export interface SeedUserOption {
  email: string;
  label: string;
  role: string;
  scope: string;
}

export const SEED_USERS: SeedUserOption[] = [
  {
    email: 'enfermeria.norte@clinicasantalucia.ec',
    label: 'Lic. Lucía Paredes',
    role: 'ENFERMERIA',
    scope: 'sede-norte',
  },
  {
    email: 'farmacia.norte@clinicasantalucia.ec',
    label: 'QF. Andrés Vera',
    role: 'FARMACIA',
    scope: 'sede-norte',
  },
  {
    email: 'farmacia.sur@clinicasantalucia.ec',
    label: 'QF. María Elena Castro',
    role: 'FARMACIA',
    scope: 'sede-sur',
  },
  {
    email: 'medico.norte@clinicasantalucia.ec',
    label: 'Dr. Carlos Mendoza',
    role: 'MEDICO',
    scope: 'sede-norte',
  },
  {
    email: 'facturacion.norte@clinicasantalucia.ec',
    label: 'Sofía Zambrano',
    role: 'FACTURACION',
    scope: 'sede-norte',
  },
  {
    email: 'gerencia@clinicasantalucia.ec',
    label: 'Ing. Valeria Torres',
    role: 'GERENCIA',
    scope: 'Global (Norte + Sur)',
  },
  {
    email: 'auditoria@clinicasantalucia.ec',
    label: 'CPA. Diego Rojas',
    role: 'AUDITORIA',
    scope: 'Global (Solo lectura)',
  },
  {
    email: 'admin.ti@clinicasantalucia.ec',
    label: 'Jairo Salvatierra',
    role: 'ADMIN_TI',
    scope: 'Global (TI)',
  },
];

export interface AuthSession {
  accessToken: string;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    isGlobalScope: boolean;
    branches: Array<{ id: string; code: string; name: string }>;
  };
}

export interface HttpTraceEntry {
  id: string;
  method: string;
  path: string;
  status: number;
  ok: boolean;
  traceId: string | null;
  durationMs: number;
  timestamp: string;
  responsePreview: unknown;
}

export interface ApiCallResult<T = unknown> {
  ok: boolean;
  status: number;
  data?: T;
  error?: {
    code?: string;
    message?: string;
    details?: unknown;
    traceId?: string;
  };
  trace: HttpTraceEntry;
}

export async function apiRequest<T = unknown>(params: {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  token?: string;
  body?: unknown;
  headers?: Record<string, string>;
}): Promise<ApiCallResult<T>> {
  const method = params.method ?? 'GET';
  const start = performance.now();
  const url = `${API_BASE_URL}${params.path}`;

  const headers: Record<string, string> = {
    ...(params.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(params.token ? { Authorization: `Bearer ${params.token}` } : {}),
    ...(params.headers ?? {}),
  };

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: params.body !== undefined ? JSON.stringify(params.body) : undefined,
    });

    const durationMs = Math.round(performance.now() - start);
    const traceId = res.headers.get('x-trace-id') || res.headers.get('x-correlation-id');
    const contentType = res.headers.get('content-type') || '';
    const parsed = contentType.includes('application/json')
      ? await res.json().catch(() => null)
      : await res.text().catch(() => null);

    const trace: HttpTraceEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      method,
      path: params.path,
      status: res.status,
      ok: res.ok,
      traceId,
      durationMs,
      timestamp: new Date().toLocaleTimeString(),
      responsePreview: parsed,
    };

    if (!res.ok) {
      const errObj =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? (parsed as { error: ApiCallResult['error'] }).error
          : { code: `HTTP_${res.status}`, message: typeof parsed === 'string' ? parsed : res.statusText };
      return { ok: false, status: res.status, error: errObj, trace };
    }

    return { ok: true, status: res.status, data: parsed as T, trace };
  } catch (networkErr) {
    const durationMs = Math.round(performance.now() - start);
    const message =
      networkErr instanceof Error
        ? networkErr.message
        : 'No se pudo conectar con el backend en localhost:3001';
    const trace: HttpTraceEntry = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      method,
      path: params.path,
      status: 0,
      ok: false,
      traceId: null,
      durationMs,
      timestamp: new Date().toLocaleTimeString(),
      responsePreview: { networkError: message },
    };
    return {
      ok: false,
      status: 0,
      error: {
        code: 'BACKEND_UNREACHABLE',
        message: `No se pudo conectar con ${API_BASE_URL}. Verifica que el backend esté corriendo con "npm run start:dev".`,
      },
      trace,
    };
  }
}
