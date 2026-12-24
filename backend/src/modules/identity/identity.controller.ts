import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Public } from '../../common/decorators/public.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  CreateBranchDto,
  CreateCabinetDto,
  CreateUserDto,
  DevTokenDto,
  UpdateCabinetStatusDto,
  UpdateSettingDto,
} from './identity.dto';
import { IdentityService } from './identity.service';

@ApiTags('Identity & Configuration')
@ApiBearerAuth()
@Controller()
export class IdentityController {
  constructor(private readonly identityService: IdentityService) {}

  @Public()
  @Post('auth/dev-token')
  @ApiOperation({
    summary: 'Emite token JWT local (solo development/test en AUTH_MODE=hybrid; deshabilitado en producción)',
  })
  issueDevToken(@Body() dto: DevTokenDto) {
    return this.identityService.issueDevToken(dto.email);
  }

  @Get('auth/me')
  @ApiOperation({ summary: 'Perfil autenticado, rol y sedes autorizadas del usuario actual' })
  me(@CurrentUser() user: AuthUser) {
    return { data: user };
  }

  @Get('branches')
  @ApiOperation({ summary: 'Listar sedes autorizadas para el usuario' })
  listBranches(@CurrentUser() user: AuthUser) {
    return this.identityService.listBranches(user);
  }

  @Post('branches')
  @Roles(RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Crear nueva sede (solo ADMIN_TI)' })
  createBranch(@Body() dto: CreateBranchDto) {
    return this.identityService.createBranch(dto);
  }

  @Get('cabinets')
  @ApiOperation({ summary: 'Listar gabinetes de seguridad de las sedes autorizadas' })
  listCabinets(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.identityService.listCabinets(user, branchId);
  }

  @Post('cabinets')
  @Roles(RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Registrar nuevo gabinete (solo ADMIN_TI)' })
  createCabinet(@Body() dto: CreateCabinetDto) {
    return this.identityService.createCabinet(dto);
  }

  @Patch('cabinets/:id/status')
  @Roles(RoleCode.ADMIN_TI, RoleCode.FARMACIA)
  @ApiOperation({ summary: 'Actualizar estado operacional de un gabinete' })
  updateCabinetStatus(
    @Param('id') id: string,
    @Body() dto: UpdateCabinetStatusDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.identityService.updateCabinetStatus(id, dto, user);
  }

  @Get('users')
  @Roles(RoleCode.ADMIN_TI, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Listar usuarios y asignación de roles/sedes' })
  listUsers() {
    return this.identityService.listUsers();
  }

  @Post('users')
  @Roles(RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Provisionar usuario OIDC en el SIG (solo ADMIN_TI)' })
  createUser(@Body() dto: CreateUserDto) {
    return this.identityService.createUser(dto);
  }

  @Get('settings')
  @Roles(RoleCode.ADMIN_TI, RoleCode.GERENCIA, RoleCode.FARMACIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Consultar parámetros de negocio (umbrales FEFO, escalamiento, cadena de frío)' })
  listSettings() {
    return this.identityService.listSettings();
  }

  @Patch('settings/:key')
  @Roles(RoleCode.ADMIN_TI, RoleCode.GERENCIA)
  @ApiOperation({ summary: 'Actualizar parámetro de negocio sin redesplegar código' })
  updateSetting(
    @Param('key') key: string,
    @Body() dto: UpdateSettingDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.identityService.updateSetting(key, dto, user);
  }
}
