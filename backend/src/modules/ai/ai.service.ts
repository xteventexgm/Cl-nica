import {
  ForbiddenException,
  Inject,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser } from '../../common/types/auth-user.type';
import { resolveAuthorizedBranchIds } from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { AI_PROVIDER_PORT, AiProviderPort } from './ai-provider.port';
import {
  AiVerifiedToolName,
  detectPromptInjection,
  resolveAiToolsForRequest,
} from './ai-rbac.policy';
import { AskAiDto } from './ai.dto';

const TOOL_VIEW_MAP: Record<AiVerifiedToolName, string> = {
  kpi_01_merma: 'v_kpi_01_merma_vencimiento',
  kpi_02_capital_riesgo: 'v_kpi_02_capital_en_riesgo',
  kpi_03_costo_especialista: 'v_kpi_03_costo_especialista',
  kpi_04_retiros_expediente: 'v_kpi_04_retiros_expediente',
  kpi_05_conciliacion_cobro: 'v_kpi_05_conciliacion_cobro',
  kpi_06_cumplimiento_fefo: 'v_kpi_06_cumplimiento_fefo',
  kpi_07_proveedores: 'v_kpi_07_cumplimiento_proveedores',
  kpi_08_aprobaciones: 'v_kpi_08_aprobaciones_criticas',
  kpi_09_iot_termico: 'v_kpi_09_iot_rango_termico',
  kpi_10_iot_disponibilidad: 'v_kpi_10_iot_latencia_disponibilidad',
  demand_forecast: 'demand_forecasts',
};

@Injectable()
export class AiService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(AI_PROVIDER_PORT) private readonly aiProvider: AiProviderPort,
  ) {}

  async ask(dto: AskAiDto, user: AuthUser) {
    const start = Date.now();
    const branchIds = resolveAuthorizedBranchIds(user, dto.branchId);
    const branchScopeLabel = branchIds ? user.branchCodes.join(', ') : 'ALL_BRANCHES';

    // 1. Defensa contra prompt injection / extracción de secretos
    const injection = detectPromptInjection(dto.question);
    if (injection.blocked) {
      await this.prisma.aiQueryLog.create({
        data: {
          userId: user.id,
          userRole: user.role,
          branchId: branchIds?.[0] ?? null,
          question: dto.question,
          authorizedTools: [],
          responseText: injection.reason!,
          provider: 'security-policy',
          model: 'guardrail-v1',
          promptInjectionBlocked: true,
          latencyMs: Date.now() - start,
        },
      });
      throw new ForbiddenException({
        code: 'AI_PROMPT_INJECTION_BLOCKED',
        message: injection.reason,
      });
    }

    // 2. Resolución RBAC + sede ANTES de consultar BD o llamar al LLM
    const resolution = resolveAiToolsForRequest({
      role: user.role,
      question: dto.question,
      isGlobalScope: user.isGlobalScope,
      authorizedBranchCodes: user.branchCodes,
    });

    if (!resolution.allowed) {
      await this.prisma.aiQueryLog.create({
        data: {
          userId: user.id,
          userRole: user.role,
          branchId: branchIds?.[0] ?? null,
          question: dto.question,
          authorizedTools: [],
          responseText: resolution.deniedReason!,
          provider: 'rbac-policy',
          model: 'guardrail-v1',
          promptInjectionBlocked: false,
          latencyMs: Date.now() - start,
        },
      });
      throw new ForbiddenException({
        code: 'AI_RBAC_SCOPE_DENIED',
        message: resolution.deniedReason,
      });
    }

    // 3. Ejecutar ÚNICAMENTE consultas parametrizadas de solo lectura sobre vistas autorizadas
    const verifiedData: Record<string, unknown> = {};
    const citations: Array<{ tool: string; sourceView: string; executedAt: string }> = [];

    for (const tool of resolution.tools) {
      const rows = await this.executeVerifiedTool(tool, branchIds);
      verifiedData[tool] = rows;
      citations.push({
        tool,
        sourceView: TOOL_VIEW_MAP[tool],
        executedAt: new Date().toISOString(),
      });
    }

    // 4. Síntesis vía capa intercambiable AiProviderPort (con degradación controlada)
    const synthesized = await this.aiProvider.synthesize({
      question: dto.question,
      userRole: user.role,
      branchScope: branchScopeLabel,
      verifiedData,
    });

    const latencyMs = Date.now() - start;

    const logEntry = await this.prisma.aiQueryLog.create({
      data: {
        userId: user.id,
        userRole: user.role,
        branchId: branchIds?.[0] ?? null,
        question: dto.question,
        authorizedTools: resolution.tools,
        verifiedData: verifiedData as Prisma.InputJsonValue,
        responseText: synthesized.answer,
        provider: synthesized.provider,
        model: synthesized.model,
        promptInjectionBlocked: false,
        tokensUsed: synthesized.tokensUsed,
        estimatedCostUsd: synthesized.estimatedCostUsd,
        latencyMs,
      },
    });

    return {
      queryId: logEntry.id,
      answer: synthesized.answer,
      provider: synthesized.provider,
      model: synthesized.model,
      degraded: synthesized.degraded,
      branchScope: branchScopeLabel,
      citations,
      verifiedData,
    };
  }

  async listLogs(user: AuthUser) {
    return this.prisma.aiQueryLog.findMany({
      where: user.isGlobalScope ? undefined : { userId: user.id },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  private async executeVerifiedTool(
    tool: AiVerifiedToolName,
    branchIds: string[] | undefined,
  ): Promise<unknown> {
    const branchFilter = branchIds
      ? Prisma.sql`WHERE branch_id IN (${Prisma.join(branchIds)})`
      : Prisma.empty;

    switch (tool) {
      case 'kpi_01_merma':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_01_merma_vencimiento ${branchFilter}`);
      case 'kpi_02_capital_riesgo':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_02_capital_en_riesgo ${branchFilter}`);
      case 'kpi_03_costo_especialista':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_03_costo_especialista ${branchFilter}`);
      case 'kpi_04_retiros_expediente':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_04_retiros_expediente ${branchFilter}`);
      case 'kpi_05_conciliacion_cobro':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_05_conciliacion_cobro ${branchFilter}`);
      case 'kpi_06_cumplimiento_fefo':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_06_cumplimiento_fefo ${branchFilter}`);
      case 'kpi_07_proveedores':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_07_cumplimiento_proveedores`);
      case 'kpi_08_aprobaciones':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_08_aprobaciones_criticas ${branchFilter}`);
      case 'kpi_09_iot_termico':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_09_iot_rango_termico ${branchFilter}`);
      case 'kpi_10_iot_disponibilidad':
        return this.prisma.$queryRaw(Prisma.sql`SELECT * FROM v_kpi_10_iot_latencia_disponibilidad ${branchFilter}`);
      case 'demand_forecast':
        return this.prisma.demandForecast.findMany({
          where: branchIds ? { branchId: { in: branchIds } } : undefined,
          include: {
            branch: { select: { code: true } },
            product: { select: { sku: true, name: true } },
          },
          orderBy: { periodStart: 'desc' },
          take: 20,
        });
    }
  }
}
