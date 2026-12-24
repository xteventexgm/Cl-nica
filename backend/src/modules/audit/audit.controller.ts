import { Controller, Get, Param, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuditService } from './audit.service';

@ApiTags('Audit')
@ApiBearerAuth()
@Controller('audit')
export class AuditController {
  constructor(private readonly auditService: AuditService) {}

  @Get('logs')
  @Roles(RoleCode.AUDITORIA, RoleCode.GERENCIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Consultar registros inmutables de auditoría (append-only)' })
  listLogs(
    @Query('branchId') branchId?: string,
    @Query('actorId') actorId?: string,
    @Query('resourceType') resourceType?: string,
    @Query('traceId') traceId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('perPage') perPage?: string,
  ) {
    return this.auditService.listLogs({
      branchId,
      actorId,
      resourceType,
      traceId,
      from,
      to,
      page: page ? Number(page) : undefined,
      perPage: perPage ? Number(perPage) : undefined,
    });
  }

  @Get('logs/:id')
  @Roles(RoleCode.AUDITORIA, RoleCode.GERENCIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Detalle de un evento de auditoría' })
  getById(@Param('id') id: string) {
    return this.auditService.getById(id);
  }
}
