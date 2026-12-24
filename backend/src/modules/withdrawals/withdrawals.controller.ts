import {
  Body,
  Controller,
  Get,
  Headers,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode, WithdrawalStatus } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  CloseWithdrawalDto,
  CreateWithdrawalDto,
  LinkEncounterDto,
  RejectWithdrawalDto,
} from './withdrawals.dto';
import { WithdrawalsService } from './withdrawals.service';

@ApiTags('Withdrawals (Custodia)')
@ApiBearerAuth()
@Controller('withdrawals')
export class WithdrawalsController {
  constructor(private readonly withdrawalsService: WithdrawalsService) {}

  @Get()
  @Roles(
    RoleCode.MEDICO,
    RoleCode.ENFERMERIA,
    RoleCode.FARMACIA,
    RoleCode.FACTURACION,
    RoleCode.GERENCIA,
    RoleCode.AUDITORIA,
  )
  @ApiOperation({ summary: 'Listar retiros controlados de las sedes autorizadas' })
  list(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('status') status?: WithdrawalStatus,
  ) {
    return this.withdrawalsService.list(user, branchId, status);
  }

  @Get(':id')
  @Roles(
    RoleCode.MEDICO,
    RoleCode.ENFERMERIA,
    RoleCode.FARMACIA,
    RoleCode.FACTURACION,
    RoleCode.GERENCIA,
    RoleCode.AUDITORIA,
  )
  @ApiOperation({ summary: 'Detalle completo de un retiro controlado' })
  getById(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.withdrawalsService.getById(id, user);
  }

  @Post()
  @Roles(RoleCode.ENFERMERIA, RoleCode.MEDICO, RoleCode.FARMACIA)
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Clave idempotente obligatoria para evitar retiros duplicados en reintentos',
  })
  @ApiOperation({
    summary:
      'Registrar retiro controlado (SELECT FOR UPDATE + FEFO + R1 sin expediente + R2 bloqueo vencidos)',
  })
  create(
    @Body() dto: CreateWithdrawalDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.withdrawalsService.create(dto, idempotencyKey, user, req.traceId);
  }

  @Patch(':id/link-encounter')
  @Roles(RoleCode.ENFERMERIA, RoleCode.MEDICO, RoleCode.FARMACIA)
  @ApiOperation({ summary: 'Vincular un retiro PENDIENTE_EXPEDIENTE a un expediente ACTIVO' })
  linkEncounter(
    @Param('id') id: string,
    @Body() dto: LinkEncounterDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.withdrawalsService.linkEncounter(id, dto, user);
  }

  @Post(':id/close')
  @Roles(RoleCode.ENFERMERIA, RoleCode.FARMACIA, RoleCode.MEDICO)
  @ApiOperation({
    summary: 'Cerrar retiro registrando cantidad realmente usada (devuelve sobrantes al lote)',
  })
  close(
    @Param('id') id: string,
    @Body() dto: CloseWithdrawalDto,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.withdrawalsService.close(id, dto, user, req.traceId);
  }

  @Post(':id/reject')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA)
  @ApiOperation({ summary: 'Rechazar retiro abierto y reintegrar stock al lote' })
  reject(
    @Param('id') id: string,
    @Body() dto: RejectWithdrawalDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.withdrawalsService.reject(id, dto, user);
  }
}
