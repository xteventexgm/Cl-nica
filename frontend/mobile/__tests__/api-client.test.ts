import { ApiClientError, apiFetch, formatApiErrorForUser } from '@/api/client';
import { createIdempotencyKey } from '@/utils/idempotency';

describe('API client & error handling', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('sends Authorization, X-Correlation-Id, Content-Type and custom Idempotency-Key', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      status: 201,
      headers: new Headers({
        'content-type': 'application/json',
        'x-trace-id': 'trace-test-001',
      }),
      json: async () => ({ id: 'wd-1', status: 'PENDIENTE_EXPEDIENTE' }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const idemKey = createIdempotencyKey('wd-test');
    expect(idemKey.length).toBeGreaterThanOrEqual(12);

    const response = await apiFetch<{ id: string }>({
      baseUrl: 'http://10.0.2.2:3001/api/v1/',
      method: 'POST',
      path: '/withdrawals',
      token: 'jwt-sample-token',
      body: { batchId: 'b-1', quantity: 1 },
      headers: { 'Idempotency-Key': idemKey },
    });

    expect(response.id).toBe('wd-1');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(calledUrl).toBe('http://10.0.2.2:3001/api/v1/withdrawals');
    const sentHeaders = init.headers as Record<string, string>;
    expect(sentHeaders.Authorization).toBe('Bearer jwt-sample-token');
    expect(sentHeaders['Idempotency-Key']).toBe(idemKey);
    expect(sentHeaders['X-Correlation-Id']).toMatch(/^mob-/);
    expect(sentHeaders['Content-Type']).toBe('application/json');
  });

  it('parses standard SIG ApiErrorResponse with traceId on 403 SoD violation', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 403,
      statusText: 'Forbidden',
      headers: new Headers({
        'content-type': 'application/json',
        'x-trace-id': 'hdr-trace-999',
      }),
      json: async () => ({
        error: {
          code: 'SEGREGATION_OF_DUTIES_VIOLATION',
          message: 'El solicitante no puede aprobar su propia solicitud',
          traceId: 'body-trace-123',
        },
      }),
    }) as unknown as typeof fetch;

    await expect(
      apiFetch({
        baseUrl: 'http://localhost:3001/api/v1',
        method: 'POST',
        path: '/approvals/ap-1/decision',
      }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 403,
      code: 'SEGREGATION_OF_DUTIES_VIOLATION',
      traceId: 'body-trace-123',
    });
  });

  it('formats clinical domain errors (R2 422, Concurrency 409, Saga 503, SoD 403) clearly', () => {
    const r2 = formatApiErrorForUser(
      new ApiClientError({
        status: 422,
        code: 'BATCH_EXPIRED',
        message: 'El lote está vencido y bloqueado por Regla R2',
        traceId: 'tr-r2',
      }),
    );
    expect(r2.title).toContain('Regla R2');
    expect(r2.traceId).toBe('tr-r2');

    const stock = formatApiErrorForUser(
      new ApiClientError({
        status: 409,
        code: 'INSUFFICIENT_STOCK',
        message: 'Stock insuficiente en lote',
        traceId: 'tr-409',
      }),
    );
    expect(stock.title).toContain('409');

    const saga = formatApiErrorForUser(
      new ApiClientError({
        status: 503,
        code: 'BILLING_FAILED_COMPENSATED',
        message: 'Fallo simulado; compensación registrada',
        traceId: 'tr-503',
      }),
    );
    expect(saga.title).toContain('503');
  });
});
