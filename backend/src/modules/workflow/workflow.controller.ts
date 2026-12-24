import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApprovalStatus, RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { ApprovalDecisionDto } from './workflow.dto';
import { WorkflowService } from './workflow.service';

@ApiTags('Workflow & Approvals (SoD)')
@ApiBearerAuth()
@Controller('workflow')
export class WorkflowController {
  constructor(private readonly workflowService: WorkflowService) {}

  @Get('approvals')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.AUDITORIA, RoleCode.ENFERMERIA, RoleCode.MEDICO)
  @ApiOperation({ summary: 'Listar solicitudes de aprobación de sedes autorizadas' })
  listApprovals(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('status') status?: ApprovalStatus,
  ) {
    return this.workflowService.listApprovals(user, branchId, status);
  }

  @Post('approvals/:id/approve')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA)
  @ApiOperation({ summary: 'Aprobar solicitud crítica (aplica Segregación de Funciones SoD)' })
  approve(
    @Param('id') id: string,
    @Body() dto: ApprovalDecisionDto,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.workflowService.approve(id, dto, user, req.traceId);
  }

  @Post('approvals/:id/reject')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA)
  @ApiOperation({ summary: 'Rechazar solicitud crítica (aplica Segregación de Funciones SoD)' })
  reject(
    @Param('id') id: string,
    @Body() dto: ApprovalDecisionDto,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.workflowService.reject(id, dto, user, req.traceId);
  }

  @Post('approvals/escalate-overdue')
  @Roles(RoleCode.GERENCIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Disparar barrido de escalamiento de aprobaciones vencidas (F2)' })
  escalateOverdue() {
    return this.workflowService.runEscalationSweep();
  }
}
