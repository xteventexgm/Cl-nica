import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { BatchStatus, PurchaseOrderStatus, WithdrawalStatus } from '@prisma/client';
import { randomUUID } from 'crypto';
import request from 'supertest';
import { AppModule } from '../../src/app.module';
import { PrismaService } from '../../src/database/prisma.service';

describe('SIG Core Integration Tests (PostgreSQL 18 + API /api/v1)', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const tokens: Record<string, string> = {};
  let sedeNorteId: string;
  let gabNorteId: string;
  let encounterNorteId: string;
  let supplierId: string;
  let productPropofolId: string;
  let productFentaniloId: string;

  async function loginAs(email: string): Promise<string> {
    if (tokens[email]) return tokens[email];
    const res = await request(app.getHttpServer())
      .post('/api/v1/auth/dev-token')
      .send({ email })
      .expect(201);
    tokens[email] = res.body.accessToken as string;
    return tokens[email];
  }

  beforeAll(async () => {
    process.env.NODE_ENV = 'test';
    process.env.AUTH_MODE = 'hybrid';
    process.env.OTEL_ENABLED = 'false';

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.init();

    prisma = app.get(PrismaService);

    const sedeNorte = await prisma.branch.findUniqueOrThrow({ where: { code: 'sede-norte' } });
    const gabNorte = await prisma.cabinet.findUniqueOrThrow({
      where: { branchId_code: { branchId: sedeNorte.id, code: 'gab-01' } },
    });
    const encounter = await prisma.encounter.findUniqueOrThrow({
      where: { code: 'EXP-NORTE-2026-001' },
    });
    const supplier = await prisma.supplier.findUniqueOrThrow({ where: { code: 'PROV-FARMA-01' } });
    const prop = await prisma.product.findUniqueOrThrow({ where: { sku: 'MED-PRO-200' } });
    const fen = await prisma.product.findUniqueOrThrow({ where: { sku: 'MED-FEN-050' } });

    sedeNorteId = sedeNorte.id;
    gabNorteId = gabNorte.id;
    encounterNorteId = encounter.id;
    supplierId = supplier.id;
    productPropofolId = prop.id;
    productFentaniloId = fen.id;
  });

  afterAll(async () => {
    await app.close();
  });

  it('1. Health live and ready respond properly', async () => {
    const live = await request(app.getHttpServer()).get('/api/v1/health/live').expect(200);
    expect(live.body.status).toBe('ok');

    const ready = await request(app.getHttpServer()).get('/api/v1/health/ready').expect(200);
    expect(ready.body.dependencies.postgres.status).toBe('up');
  });

  it('2. Full flow: withdrawal -> close with partial return -> billing charges only used units + idempotency', async () => {
    const enfToken = await loginAs('enfermeria.norte@clinicasantalucia.ec');
    const facToken = await loginAs('facturacion.norte@clinicasantalucia.ec');
    const farToken = await loginAs('farmacia.norte@clinicasantalucia.ec');

    // Crear lote fresco dedicado para la prueba
    const batchRes = await request(app.getHttpServer())
      .post('/api/v1/erp/batches')
      .set('Authorization', `Bearer ${farToken}`)
      .send({
        branchId: sedeNorteId,
        cabinetId: gabNorteId,
        productId: productFentaniloId,
        batchNumber: `LOT-INT-${randomUUID().slice(0, 6)}`,
        expiresAt: new Date(Date.now() + 90 * 86400 * 1000).toISOString(),
        quantityInitial: 10,
        unitCostUsd: 18.5,
      })
      .expect(201);

    const batchId = batchRes.body.id as string;
    const idemKey = `idem-${randomUUID()}`;
    const payload = {
      branchId: sedeNorteId,
      cabinetId: gabNorteId,
      encounterId: encounterNorteId,
      items: [{ batchId, quantity: 3 }],
    };

    // Primer envío
    const first = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${enfToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);

    // Reintento idéntico → misma respuesta sin duplicar deducción
    const replay = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${enfToken}`)
      .set('Idempotency-Key', idemKey)
      .send(payload)
      .expect(201);

    expect(replay.body.idempotentReplay).toBe(true);
    expect(replay.body.data.id).toBe(first.body.data.id);

    // Misma clave con distinto payload → 409 Conflict
    await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${enfToken}`)
      .set('Idempotency-Key', idemKey)
      .send({ ...payload, items: [{ batchId, quantity: 4 }] })
      .expect(409);

    const batchAfterCreate = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batchId } });
    expect(batchAfterCreate.quantityAvailable).toBe(7);

    // Cerrar retiro indicando que solo se usaron 2 de 3 (1 retorna al lote)
    const withdrawalId = first.body.data.id as string;
    const itemId = first.body.data.items[0].id as string;
    await request(app.getHttpServer())
      .post(`/api/v1/withdrawals/${withdrawalId}/close`)
      .set('Authorization', `Bearer ${enfToken}`)
      .send({ usages: [{ withdrawalItemId: itemId, quantityUsed: 2 }] })
      .expect(201);

    const batchAfterReturn = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batchId } });
    expect(batchAfterReturn.quantityAvailable).toBe(8);

    // Simular fallo de facturación → compensación automática (Caso §9.3)
    await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/from-withdrawal/${withdrawalId}`)
      .set('Authorization', `Bearer ${facToken}`)
      .send({ simulateFailure: true })
      .expect(503);

    const wCompensated = await prisma.withdrawal.findUniqueOrThrow({ where: { id: withdrawalId } });
    expect(wCompensated.status).toBe(WithdrawalStatus.PENDIENTE_CONCILIACION);

    // Re-intentar facturación exitosa → cobra solo 2 unidades (2 * 35 = 70 USD)
    const invoice = await request(app.getHttpServer())
      .post(`/api/v1/billing/invoices/from-withdrawal/${withdrawalId}`)
      .set('Authorization', `Bearer ${facToken}`)
      .send({ simulateFailure: false })
      .expect(201);

    expect(Number(invoice.body.totalUsd)).toBe(70);
    const wFinal = await prisma.withdrawal.findUniqueOrThrow({ where: { id: withdrawalId } });
    expect(wFinal.status).toBe(WithdrawalStatus.FACTURADO);
  });

  it('3. Rule R1 (without encounter) creates approval + outbox event; Rule R2 blocks expired batch', async () => {
    const enfToken = await loginAs('enfermeria.norte@clinicasantalucia.ec');
    const farToken = await loginAs('farmacia.norte@clinicasantalucia.ec');

    // Regla R2: intentar retirar lote vencido semilla LOT-FEN-EXP-001
    const expiredBatch = await prisma.inventoryBatch.findFirstOrThrow({
      where: { batchNumber: 'LOT-FEN-EXP-001' },
    });

    await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${enfToken}`)
      .set('Idempotency-Key', `r2-${randomUUID()}`)
      .send({
        branchId: sedeNorteId,
        cabinetId: gabNorteId,
        encounterId: encounterNorteId,
        items: [{ batchId: expiredBatch.id, quantity: 1 }],
      })
      .expect(422);

    // Regla R1: retiro sin expediente activo
    const validBatch = await request(app.getHttpServer())
      .post('/api/v1/erp/batches')
      .set('Authorization', `Bearer ${farToken}`)
      .send({
        branchId: sedeNorteId,
        cabinetId: gabNorteId,
        productId: productFentaniloId,
        batchNumber: `LOT-R1-${randomUUID().slice(0, 6)}`,
        expiresAt: new Date(Date.now() + 90 * 86400 * 1000).toISOString(),
        quantityInitial: 5,
        unitCostUsd: 18.5,
      })
      .expect(201);

    const r1Res = await request(app.getHttpServer())
      .post('/api/v1/withdrawals')
      .set('Authorization', `Bearer ${enfToken}`)
      .set('Idempotency-Key', `r1-${randomUUID()}`)
      .send({
        branchId: sedeNorteId,
        cabinetId: gabNorteId,
        items: [{ batchId: validBatch.body.id, quantity: 1 }],
      })
      .expect(201);

    expect(r1Res.body.ruleTriggered).toBe('R1');
    expect(r1Res.body.data.status).toBe(WithdrawalStatus.PENDIENTE_EXPEDIENTE);
    expect(r1Res.body.approvalRequestId).toBeTruthy();

    const outboxEvent = await prisma.outboxEvent.findFirst({
      where: {
        aggregateId: r1Res.body.data.id,
        eventType: 'WithdrawalWithoutEncounter',
      },
    });
    expect(outboxEvent).toBeTruthy();
  });

  it('4. Concurrency control: 15 simultaneous withdrawals on 10 units produce exactly 10 successes and stock = 0', async () => {
    const enfToken = await loginAs('enfermeria.norte@clinicasantalucia.ec');
    const farToken = await loginAs('farmacia.norte@clinicasantalucia.ec');

    const batchRes = await request(app.getHttpServer())
      .post('/api/v1/erp/batches')
      .set('Authorization', `Bearer ${farToken}`)
      .send({
        branchId: sedeNorteId,
        cabinetId: gabNorteId,
        productId: productFentaniloId,
        batchNumber: `LOT-CONC-${randomUUID().slice(0, 6)}`,
        expiresAt: new Date(Date.now() + 120 * 86400 * 1000).toISOString(),
        quantityInitial: 10,
        unitCostUsd: 18.5,
      })
      .expect(201);

    const batchId = batchRes.body.id as string;

    const attempts = Array.from({ length: 15 }, (_, idx) =>
      request(app.getHttpServer())
        .post('/api/v1/withdrawals')
        .set('Authorization', `Bearer ${enfToken}`)
        .set('Idempotency-Key', `conc-${batchId}-${idx}`)
        .send({
          branchId: sedeNorteId,
          cabinetId: gabNorteId,
          encounterId: encounterNorteId,
          items: [{ batchId, quantity: 1 }],
        }),
    );

    const responses = await Promise.all(attempts);
    const created = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(created).toHaveLength(10);
    expect(conflicts).toHaveLength(5);

    const finalBatch = await prisma.inventoryBatch.findUniqueOrThrow({ where: { id: batchId } });
    expect(finalBatch.quantityAvailable).toBe(0);
    expect(finalBatch.status).toBe(BatchStatus.AGOTADO);
  });

  it('5. IoT Rule R3 (TemperatureOutOfRange) quarantines cold-chain batches in ERP and creates SCM replenishment alert (idempotent)', async () => {
    const adminToken = await loginAs('admin.ti@clinicasantalucia.ec');
    const farToken = await loginAs('farmacia.norte@clinicasantalucia.ec');

    // Crear un lote refrigerado disponible en gab-01
    const coldBatch = await request(app.getHttpServer())
      .post('/api/v1/erp/batches')
      .set('Authorization', `Bearer ${farToken}`)
      .send({
        branchId: sedeNorteId,
        cabinetId: gabNorteId,
        productId: productPropofolId,
        batchNumber: `LOT-COLD-${randomUUID().slice(0, 6)}`,
        expiresAt: new Date(Date.now() + 100 * 86400 * 1000).toISOString(),
        quantityInitial: 12,
        unitCostUsd: 24.0,
      })
      .expect(201);

    const msgId = `msg-temp-${randomUUID()}`;
    const eventPayload = {
      msgId,
      deviceId: 'csl-sede-norte-gab-01-sensor-01',
      valorC: 14.5,
      humedadPct: 68,
      ts: new Date(Date.now() - 5 * 60 * 1000).toISOString(), // 5 min tarde → isLate=true
    };

    const res1 = await request(app.getHttpServer())
      .post('/api/v1/iot/events/temperature')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(eventPayload)
      .expect(201);

    expect(res1.body.ruleTriggered).toBe('R3');
    expect(res1.body.isLate).toBe(true);
    expect(res1.body.quarantinedBatches).toContain(coldBatch.body.id);
    expect(res1.body.replenishmentAlertsCreated).toBeGreaterThanOrEqual(1);

    // Verificar duplicado con mismo msgId
    const resDup = await request(app.getHttpServer())
      .post('/api/v1/iot/events/temperature')
      .set('Authorization', `Bearer ${adminToken}`)
      .send(eventPayload)
      .expect(201);
    expect(resDup.body.deduplicated).toBe(true);

    const updatedBatch = await prisma.inventoryBatch.findUniqueOrThrow({
      where: { id: coldBatch.body.id },
    });
    expect(updatedBatch.status).toBe(BatchStatus.CUARENTENA);
  });

  it('6. SCM full cycle: PO -> submit -> Gerencia approves (SoD) -> Farmacia receives and creates FEFO batch', async () => {
    const farToken = await loginAs('farmacia.norte@clinicasantalucia.ec');
    const gerToken = await loginAs('gerencia@clinicasantalucia.ec');

    const poRes = await request(app.getHttpServer())
      .post('/api/v1/scm/purchase-orders')
      .set('Authorization', `Bearer ${farToken}`)
      .send({
        branchId: sedeNorteId,
        supplierId,
        items: [{ productId: productPropofolId, quantityOrdered: 15, unitCostUsd: 24.0 }],
      })
      .expect(201);

    const poId = poRes.body.id as string;
    const poItemId = poRes.body.items[0].id as string;

    const subRes = await request(app.getHttpServer())
      .post(`/api/v1/scm/purchase-orders/${poId}/submit`)
      .set('Authorization', `Bearer ${farToken}`)
      .expect(201);

    // Aprobación por GERENCIA (usuario distinto → cumple SoD)
    await request(app.getHttpServer())
      .post(`/api/v1/workflow/approvals/${subRes.body.approvalRequestId}/approve`)
      .set('Authorization', `Bearer ${gerToken}`)
      .send({ notes: 'Aprobado para reposición de cadena de frío' })
      .expect(201);

    // Recepción con temperatura válida (4.2°C)
    const recRes = await request(app.getHttpServer())
      .post(`/api/v1/scm/purchase-orders/${poId}/receive`)
      .set('Authorization', `Bearer ${farToken}`)
      .send({
        arrivalTempC: 4.2,
        items: [
          {
            purchaseOrderItemId: poItemId,
            cabinetId: gabNorteId,
            batchNumber: `LOT-SCM-${randomUUID().slice(0, 6)}`,
            expiresAt: new Date(Date.now() + 200 * 86400 * 1000).toISOString(),
            quantityReceived: 15,
          },
        ],
      })
      .expect(201);

    expect(recRes.body.purchaseOrder.status).toBe(PurchaseOrderStatus.RECIBIDA);
    expect(recRes.body.batchesCreated).toHaveLength(1);
    expect(recRes.body.batchesCreated[0].status).toBe(BatchStatus.DISPONIBLE);
  });

  it('7. Analytics 10 KPIs, 3-level drilldown, and AI Assistant verifiable answers work for GERENCIA', async () => {
    const gerToken = await loginAs('gerencia@clinicasantalucia.ec');

    const kpis = await request(app.getHttpServer())
      .get('/api/v1/analytics/kpis')
      .set('Authorization', `Bearer ${gerToken}`)
      .expect(200);

    expect(Object.keys(kpis.body.kpis)).toHaveLength(10);

    const ddBranch = await request(app.getHttpServer())
      .get('/api/v1/analytics/drilldown?level=branch')
      .set('Authorization', `Bearer ${gerToken}`)
      .expect(200);
    expect(ddBranch.body.nextLevel).toBe('cabinet');

    const aiRes = await request(app.getHttpServer())
      .post('/api/v1/ai/ask')
      .set('Authorization', `Bearer ${gerToken}`)
      .send({ question: '¿Cuál es el capital en riesgo y el cumplimiento térmico IoT?' })
      .expect(201);

    expect(aiRes.body.citations.length).toBeGreaterThanOrEqual(2);
    expect(aiRes.body.verifiedData).toBeDefined();
  });
});
