import { Platform } from 'react-native';
import { ApiErrorResponse } from './api-types';

export function getDefaultApiUrl(): string {
  const fromEnv = process.env.EXPO_PUBLIC_API_URL;
  if (fromEnv && fromEnv.trim().length > 0) {
    return fromEnv.trim().replace(/\/+$/, '');
  }
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:3001/api/v1';
  }
  return 'http://localhost:3001/api/v1';
}

export class ApiClientError extends Error {
  readonly status: number;
  readonly code: string;
  readonly traceId: string | null;
  readonly details?: unknown;

  constructor(params: {
    status: number;
    code: string;
    message: string;
    traceId?: string | null;
    details?: unknown;
  }) {
    super(params.message);
    this.name = 'ApiClientError';
    this.status = params.status;
    this.code = params.code;
    this.traceId = params.traceId ?? null;
    this.details = params.details;
  }
}

export interface RequestOptions {
  baseUrl: string;
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  path: string;
  token?: string | null;
  body?: unknown;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export function buildCorrelationId(): string {
  return `mob-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export async function apiFetch<T>(options: RequestOptions): Promise<T> {
  const method = options.method ?? 'GET';
  const baseUrl = options.baseUrl.replace(/\/+$/, '');
  const url = `${baseUrl}${options.path}`;
  const timeoutMs = options.timeoutMs ?? 12000;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'X-Correlation-Id': buildCorrelationId(),
    ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
    ...(options.headers ?? {}),
  };

  try {
    const response = await fetch(url, {
      method,
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });

    clearTimeout(timer);

    const traceId =
      response.headers.get('x-trace-id') || response.headers.get('x-correlation-id');
    const contentType = response.headers.get('content-type') || '';
    const parsed = contentType.includes('application/json')
      ? await response.json().catch(() => null)
      : await response.text().catch(() => null);

    if (!response.ok) {
      const apiErr =
        parsed && typeof parsed === 'object' && 'error' in parsed
          ? (parsed as ApiErrorResponse).error
          : null;

      throw new ApiClientError({
        status: response.status,
        code: apiErr?.code || `HTTP_${response.status}`,
        message:
          apiErr?.message ||
          (typeof parsed === 'string' && parsed.length > 0 ? parsed : response.statusText) ||
          'Error en la comunicación con el servidor.',
        traceId: apiErr?.traceId ?? traceId,
        details: apiErr?.details,
      });
    }

    return parsed as T;
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof ApiClientError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw new ApiClientError({
        status: 0,
        code: 'REQUEST_TIMEOUT',
        message: `Tiempo de espera agotado al conectar con ${baseUrl}.`,
      });
    }
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_UNREACHABLE',
      message: `No se pudo alcanzar el backend (${baseUrl}). Verifica Wi-Fi, IP LAN y Docker.`,
    });
  }
}

export function formatApiErrorForUser(err: unknown): {
  title: string;
  message: string;
  code: string;
  traceId: string | null;
} {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case 'SEGREGATION_OF_DUTIES_VIOLATION':
        return {
          title: 'Bloqueo SoD (403)',
          message: err.message,
          code: err.code,
          traceId: err.traceId,
        };
      case 'BATCH_EXPIRED':
      case 'BATCH_IN_QUARANTINE':
        return {
          title: 'Regla R2 — Lote bloqueado (422)',
          message: err.message,
          code: err.code,
          traceId: err.traceId,
        };
      case 'INSUFFICIENT_STOCK':
        return {
          title: 'Stock insuficiente (409)',
          message: err.message,
          code: err.code,
          traceId: err.traceId,
        };
      case 'BILLING_FAILED_COMPENSATED':
        return {
          title: 'Compensación ejecutada (503)',
          message: err.message,
          code: err.code,
          traceId: err.traceId,
        };
      case 'BRANCH_ACCESS_DENIED':
      case 'ROLE_FORBIDDEN':
      case 'AI_RBAC_SCOPE_DENIED':
      case 'AI_PROMPT_INJECTION_BLOCKED':
        return {
          title: `Acceso denegado (${err.status})`,
          message: err.message,
          code: err.code,
          traceId: err.traceId,
        };
      default:
        return {
          title: err.status > 0 ? `Error HTTP ${err.status}` : 'Sin conexión',
          message: err.message,
          code: err.code,
          traceId: err.traceId,
        };
    }
  }
  return {
    title: 'Error inesperado',
    message: err instanceof Error ? err.message : 'Ocurrió un error inesperado.',
    code: 'UNKNOWN_ERROR',
    traceId: null,
  };
}
