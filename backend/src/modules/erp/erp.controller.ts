import { Body, Controller, Get, Post, Query, Req } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BatchStatus, RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { CreateBatchDto, CreateProductDto, CreateWastageDto } from './erp.dto';
import { ErpService } from './erp.service';

@ApiTags('ERP & FEFO')
@ApiBearerAuth()
@Controller('erp')
export class ErpController {
  constructor(private readonly erpService: ErpService) {}

  @Get('products')
  @ApiOperation({ summary: 'Catálogo de medicamentos controlados e insumos de alto costo' })
  listProducts() {
    return this.erpService.listProducts();
  }

  @Post('products')
  @Roles(RoleCode.FARMACIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Registrar nuevo producto en el catálogo ERP' })
  createProduct(@Body() dto: CreateProductDto) {
    return this.erpService.createProduct(dto);
  }

  @Get('batches')
  @ApiOperation({ summary: 'Listar lotes ordenados por FEFO (vencimiento ascendente)' })
  listBatches(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('status') status?: BatchStatus,
  ) {
    return this.erpService.listBatches(user, branchId, status);
  }

  @Post('batches')
  @Roles(RoleCode.FARMACIA)
  @ApiOperation({ summary: 'Ingresar nuevo lote al inventario con trazabilidad de movimiento' })
  createBatch(@Body() dto: CreateBatchDto, @CurrentUser() user: AuthUser) {
    return this.erpService.createBatch(dto, user);
  }

  @Get('batches/fefo-suggestion')
  @Roles(RoleCode.ENFERMERIA, RoleCode.FARMACIA, RoleCode.MEDICO)
  @ApiOperation({ summary: 'Sugerencia FEFO (lote más próximo a vencer elegible) para retiro' })
  suggestFefo(
    @CurrentUser() user: AuthUser,
    @Query('productId') productId: string,
    @Query('branchId') branchId: string,
    @Query('qty') qty = '1',
  ) {
    return this.erpService.suggestFefo(user, productId, branchId, Number(qty));
  }

  @Get('movements')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Libro mayor de movimientos de inventario' })
  listMovements(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('batchId') batchId?: string,
  ) {
    return this.erpService.listMovements(user, branchId, batchId);
  }

  @Get('wastage')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Listar registros y solicitudes de merma' })
  listWastage(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.erpService.listWastage(user, branchId);
  }

  @Post('wastage')
  @Roles(RoleCode.FARMACIA)
  @ApiOperation({ summary: 'Solicitar registro de merma (crea aprobación gerencial con SoD)' })
  createWastage(
    @Body() dto: CreateWastageDto,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.erpService.createWastageRequest(dto, user, req.traceId);
  }
}
