import { Body, Controller, Get, Param, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  CreatePurchaseOrderDto,
  CreateSupplierDto,
  ReceivePurchaseOrderDto,
} from './scm.dto';
import { ScmService } from './scm.service';

@ApiTags('SCM (Abastecimiento)')
@ApiBearerAuth()
@Controller('scm')
export class ScmController {
  constructor(private readonly scmService: ScmService) {}

  @Get('suppliers')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.AUDITORIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Listar proveedores activos' })
  listSuppliers() {
    return this.scmService.listSuppliers();
  }

  @Post('suppliers')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Registrar proveedor' })
  createSupplier(@Body() dto: CreateSupplierDto) {
    return this.scmService.createSupplier(dto);
  }

  @Get('purchase-orders')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Listar órdenes de compra por sede' })
  listPurchaseOrders(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.scmService.listPurchaseOrders(user, branchId);
  }

  @Post('purchase-orders')
  @Roles(RoleCode.FARMACIA)
  @ApiOperation({ summary: 'Crear orden de compra en borrador' })
  createPurchaseOrder(@Body() dto: CreatePurchaseOrderDto, @CurrentUser() user: AuthUser) {
    return this.scmService.createPurchaseOrder(dto, user);
  }

  @Post('purchase-orders/:id/submit')
  @Roles(RoleCode.FARMACIA)
  @ApiOperation({ summary: 'Enviar OC a aprobación gerencial (SoD)' })
  submitPurchaseOrder(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.scmService.submitPurchaseOrder(id, user, req.traceId);
  }

  @Post('purchase-orders/:id/receive')
  @Roles(RoleCode.FARMACIA)
  @ApiOperation({
    summary: 'Recibir OC con control térmico y crear lotes FEFO automáticamente',
  })
  receivePurchaseOrder(
    @Param('id') id: string,
    @Body() dto: ReceivePurchaseOrderDto,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.scmService.receivePurchaseOrder(id, dto, user, req.traceId);
  }

  @Get('replenishment-alerts')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Alertas de reposición generadas por stock mínimo o cuarentena IoT' })
  listReplenishmentAlerts(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.scmService.listReplenishmentAlerts(user, branchId);
  }
}
