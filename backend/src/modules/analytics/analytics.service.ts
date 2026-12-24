import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import PDFDocument from 'pdfkit';
import { AuthUser } from '../../common/types/auth-user.type';
import { resolveAuthorizedBranchIds } from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';

@Injectable()
export class AnalyticsService {
  constructor(private readonly prisma: PrismaService) {}

  async getAllKpis(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    const branchFilter = branchIds
      ? Prisma.sql`WHERE branch_id IN (${Prisma.join(branchIds)})`
      : Prisma.empty;

    const [
      kpi01,
      kpi02,
      kpi03,
      kpi04,
      kpi05,
      kpi06,
      kpi07,
      kpi08,
      kpi09,
      kpi10,
    ] = await Promise.all([
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_01_merma_vencimiento ${branchFilter}`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_02_capital_en_riesgo ${branchFilter}`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_03_costo_especialista ${branchFilter}`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_04_retiros_expediente ${branchFilter}`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_05_conciliacion_cobro ${branchFilter}`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_06_cumplimiento_fefo ${branchFilter}`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_07_cumplimiento_proveedores`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_08_aprobaciones_criticas ${branchFilter}`),
      this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_09_iot_rango_termico ${branchFilter}`),
      this.prisma.$queryRaw(
        Prisma.sql`SELECT * FROM v_kpi_10_iot_latencia_disponibilidad ${branchFilter}`,
      ),
    ]);

    return {
      generatedAt: new Date().toISOString(),
      branchScope: branchIds ?? 'ALL_BRANCHES',
      kpis: {
        kpi01_merma_vencimiento: kpi01,
        kpi02_capital_en_riesgo: kpi02,
        kpi03_costo_especialista: kpi03,
        kpi04_retiros_expediente: kpi04,
        kpi05_conciliacion_cobro: kpi05,
        kpi06_cumplimiento_fefo: kpi06,
        kpi07_cumplimiento_proveedores: kpi07,
        kpi08_aprobaciones_criticas: kpi08,
        kpi09_iot_rango_termico: kpi09,
        kpi10_iot_latencia_disponibilidad: kpi10,
      },
    };
  }

  /**
   * Drill-down de 3 niveles exigido en §10: sede → gabinete → lote.
   */
  async getDrilldown(
    user: AuthUser,
    level: 'branch' | 'cabinet' | 'lot',
    branchId?: string,
    cabinetId?: string,
  ) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);

    if (level === 'branch') {
      const filter = branchIds
        ? Prisma.sql`WHERE b.id IN (${Prisma.join(branchIds)})`
        : Prisma.empty;
      const rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT
          b.id AS branch_id,
          b.code AS branch_code,
          b.name AS branch_name,
          COALESCE(m.wastage_total_usd, 0) AS wastage_total_usd,
          COALESCE(r.total_capital_at_risk_usd, 0) AS capital_at_risk_usd,
          COUNT(DISTINCT c.id)::int AS cabinets_count
        FROM branches b
        LEFT JOIN v_kpi_01_merma_vencimiento m ON m.branch_id = b.id
        LEFT JOIN v_kpi_02_capital_en_riesgo r ON r.branch_id = b.id
        LEFT JOIN cabinets c ON c.branch_id = b.id
        ${filter}
        GROUP BY b.id, b.code, b.name, m.wastage_total_usd, r.total_capital_at_risk_usd
        ORDER BY b.code ASC
      `);
      return { level: 'branch', nextLevel: 'cabinet', data: rows };
    }

    if (level === 'cabinet') {
      const filter = branchIds
        ? Prisma.sql`WHERE c.branch_id IN (${Prisma.join(branchIds)})`
        : Prisma.empty;
      const rows = await this.prisma.$queryRaw(Prisma.sql`
        SELECT
          c.id AS cabinet_id,
          c.code AS cabinet_code,
          c.name AS cabinet_name,
          c.branch_id,
          c.status,
          COALESCE(t.in_range_pct, 100) AS thermal_in_range_pct,
          COALESCE(SUM(ib.quantity_available * ib.unit_cost_usd), 0)::numeric(12,2) AS inventory_value_usd,
          COALESCE(SUM(ib.quantity_available * ib.unit_cost_usd) FILTER (WHERE ib.status IN ('CUARENTENA', 'VENCIDO')), 0)::numeric(12,2) AS at_risk_usd
        FROM cabinets c
        LEFT JOIN v_kpi_09_iot_rango_termico t ON t.cabinet_id = c.id
        LEFT JOIN inventory_batches ib ON ib.cabinet_id = c.id
        ${filter}
        GROUP BY c.id, c.code, c.name, c.branch_id, c.status, t.in_range_pct
        ORDER BY c.code ASC
      `);
      return { level: 'cabinet', nextLevel: 'lot', data: rows };
    }

    const batches = await this.prisma.inventoryBatch.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(cabinetId ? { cabinetId } : {}),
      },
      include: {
        product: { select: { sku: true, name: true, requiresColdChain: true } },
        cabinet: { select: { code: true, name: true } },
        branch: { select: { code: true } },
      },
      orderBy: [{ expiresAt: 'asc' }],
    });

    return {
      level: 'lot',
      nextLevel: null,
      data: batches.map((b) => ({
        batchId: b.id,
        batchNumber: b.batchNumber,
        branchCode: b.branch.code,
        cabinetCode: b.cabinet.code,
        productSku: b.product.sku,
        productName: b.product.name,
        status: b.status,
        expiresAt: b.expiresAt,
        quantityAvailable: b.quantityAvailable,
        valueUsd: Number((b.quantityAvailable * Number(b.unitCostUsd)).toFixed(2)),
      })),
    };
  }

  async getForecast(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    const forecasts = await this.prisma.demandForecast.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        product: { select: { id: true, sku: true, name: true } },
      },
      orderBy: { periodStart: 'desc' },
    });

    const mapes = forecasts
      .map((f) => (f.mapePct !== null ? Number(f.mapePct) : null))
      .filter((v): v is number => v !== null);
    const avgMape =
      mapes.length > 0 ? Number((mapes.reduce((a, b) => a + b, 0) / mapes.length).toFixed(2)) : null;

    return {
      avgMapePct: avgMape,
      acceptableThresholdMapePct: 15,
      forecasts,
    };
  }

  async generateWeeklyShrinkagePdf(user: AuthUser, branchId?: string): Promise<Buffer> {
    const kpiData = await this.getAllKpis(user, branchId);
    return new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({ margin: 40 });
      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', reject);

      doc.fontSize(18).text('Clínica Santa Lucía — Reporte Semanal de Merma y Cadena de Frío');
      doc.moveDown(0.5);
      doc.fontSize(10).text(`Generado: ${kpiData.generatedAt} | Solicitado por: ${user.fullName} (${user.role})`);
      doc.moveDown();

      doc.fontSize(13).text('KPI-01 · Merma por Sede');
      doc.fontSize(10).text(JSON.stringify(kpiData.kpis.kpi01_merma_vencimiento, null, 2));
      doc.moveDown();

      doc.fontSize(13).text('KPI-05 · Conciliación Retiro–Cobro');
      doc.fontSize(10).text(JSON.stringify(kpiData.kpis.kpi05_conciliacion_cobro, null, 2));
      doc.moveDown();

      doc.fontSize(13).text('KPI-09 · Cumplimiento Térmico IoT (2–8 °C)');
      doc.fontSize(10).text(JSON.stringify(kpiData.kpis.kpi09_iot_rango_termico, null, 2));

      doc.end();
    });
  }
}
