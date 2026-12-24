import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { BillWithdrawalDto } from './billing.dto';
import { BillingService } from './billing.service';

@ApiTags('Billing (Facturación Simulada)')
@ApiBearerAuth()
@Controller('billing')
export class BillingController {
  constructor(private readonly billingService: BillingService) {}

  @Get('invoices')
  @Roles(RoleCode.FACTURACION, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Listar facturas simuladas por sede' })
  listInvoices(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.billingService.listInvoices(user, branchId);
  }

  @Get('compensations')
  @Roles(RoleCode.FACTURACION, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Listar compensaciones de facturación ejecutadas (BillingFailed)' })
  listCompensations(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.billingService.listCompensations(user, branchId);
  }

  @Post('invoices/from-withdrawal/:withdrawalId')
  @Roles(RoleCode.FACTURACION)
  @ApiOperation({
    summary:
      'Emitir factura simulada por lo consumido en un retiro cerrado (con compensación automática ante fallo)',
  })
  billWithdrawal(
    @Param('withdrawalId') withdrawalId: string,
    @Body() dto: BillWithdrawalDto,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.billingService.billWithdrawal(withdrawalId, dto, user, req.traceId);
  }
}
