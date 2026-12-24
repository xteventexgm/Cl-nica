import { Controller, Get, Query, Res } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { AnalyticsService } from './analytics.service';

@ApiTags('Analytics & BI (10 KPIs)')
@ApiBearerAuth()
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analyticsService: AnalyticsService) {}

  @Get('kpis')
  @Roles(RoleCode.GERENCIA, RoleCode.AUDITORIA, RoleCode.FARMACIA, RoleCode.FACTURACION)
  @ApiOperation({ summary: 'Consultar los 10 KPI oficiales (8 gerenciales + 2 IoT) filtrados por sede' })
  getKpis(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.analyticsService.getAllKpis(user, branchId);
  }

  @Get('drilldown')
  @Roles(RoleCode.GERENCIA, RoleCode.AUDITORIA, RoleCode.FARMACIA)
  @ApiOperation({ summary: 'Drill-down gerencial de 3 niveles: sede → gabinete → lote' })
  getDrilldown(
    @CurrentUser() user: AuthUser,
    @Query('level') level: 'branch' | 'cabinet' | 'lot' = 'branch',
    @Query('branchId') branchId?: string,
    @Query('cabinetId') cabinetId?: string,
  ) {
    return this.analyticsService.getDrilldown(user, level, branchId, cabinetId);
  }

  @Get('forecast')
  @Roles(RoleCode.GERENCIA, RoleCode.FARMACIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Pronósticos de consumo y métrica MAPE por sede y medicamento' })
  getForecast(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.analyticsService.getForecast(user, branchId);
  }

  @Get('reports/weekly-shrinkage.pdf')
  @Roles(RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Generar PDF semanal de merma y KPI IoT para flujo n8n F6' })
  async getWeeklyPdf(
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
    @Query('branchId') branchId?: string,
  ) {
    const buffer = await this.analyticsService.generateWeeklyShrinkagePdf(user, branchId);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', 'inline; filename="reporte-semanal-merma.pdf"');
    return res.send(buffer);
  }
}
