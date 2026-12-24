import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { EncounterStatus, PatientSegment, RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  CreateEncounterDto,
  CreateOpportunityDto,
  CreatePatientAlertDto,
  CreatePatientDto,
  UpdateOpportunityStageDto,
} from './crm.dto';
import { CrmService } from './crm.service';

@ApiTags('CRM 360°')
@ApiBearerAuth()
@Controller('crm')
export class CrmController {
  constructor(private readonly crmService: CrmService) {}

  @Get('patients')
  @Roles(
    RoleCode.MEDICO,
    RoleCode.ENFERMERIA,
    RoleCode.FARMACIA,
    RoleCode.FACTURACION,
    RoleCode.GERENCIA,
    RoleCode.AUDITORIA,
  )
  @ApiOperation({ summary: 'Listar pacientes con filtro por sede y segmentación' })
  listPatients(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('segment') segment?: PatientSegment,
  ) {
    return this.crmService.listPatients(user, branchId, segment);
  }

  @Post('patients')
  @Roles(RoleCode.MEDICO, RoleCode.ENFERMERIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Registrar paciente en la sede autorizada' })
  createPatient(@Body() dto: CreatePatientDto, @CurrentUser() user: AuthUser) {
    return this.crmService.createPatient(dto, user);
  }

  @Get('patients/:id/360')
  @Roles(RoleCode.MEDICO, RoleCode.ENFERMERIA, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Historial 360° del paciente: expedientes, retiros, facturación, oportunidades y alertas' })
  getPatient360(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.crmService.getPatient360(id, user);
  }

  @Get('opportunities')
  @Roles(RoleCode.MEDICO, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Listar oportunidades/tratamientos programados de alto costo' })
  listOpportunities(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.crmService.listOpportunities(user, branchId);
  }

  @Post('opportunities')
  @Roles(RoleCode.MEDICO, RoleCode.GERENCIA)
  @ApiOperation({ summary: 'Crear oportunidad / derivación clínica' })
  createOpportunity(@Body() dto: CreateOpportunityDto, @CurrentUser() user: AuthUser) {
    return this.crmService.createOpportunity(dto, user);
  }

  @Patch('opportunities/:id/stage')
  @Roles(RoleCode.MEDICO, RoleCode.GERENCIA)
  @ApiOperation({ summary: 'Actualizar etapa de oportunidad clínica' })
  updateOpportunityStage(
    @Param('id') id: string,
    @Body() dto: UpdateOpportunityStageDto,
    @CurrentUser() user: AuthUser,
  ) {
    return this.crmService.updateOpportunityStage(id, dto, user);
  }

  @Get('encounters')
  @Roles(
    RoleCode.MEDICO,
    RoleCode.ENFERMERIA,
    RoleCode.FARMACIA,
    RoleCode.FACTURACION,
    RoleCode.GERENCIA,
    RoleCode.AUDITORIA,
  )
  @ApiOperation({ summary: 'Listar expedientes/encuentros clínicos (filtrable por estado ACTIVO)' })
  listEncounters(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('status') status?: EncounterStatus,
  ) {
    return this.crmService.listEncounters(user, branchId, status);
  }

  @Post('encounters')
  @Roles(RoleCode.MEDICO)
  @ApiOperation({ summary: 'Abrir nuevo expediente clínico activo (solo MEDICO)' })
  createEncounter(@Body() dto: CreateEncounterDto, @CurrentUser() user: AuthUser) {
    return this.crmService.createEncounter(dto, user);
  }

  @Patch('encounters/:id/close')
  @Roles(RoleCode.MEDICO)
  @ApiOperation({ summary: 'Cerrar expediente clínico' })
  closeEncounter(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.crmService.closeEncounter(id, user);
  }

  @Get('alerts')
  @Roles(RoleCode.MEDICO, RoleCode.ENFERMERIA, RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.AUDITORIA)
  @ApiOperation({ summary: 'Listar alertas clínicas CRM' })
  listAlerts(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.crmService.listAlerts(user, branchId);
  }

  @Post('alerts')
  @Roles(RoleCode.MEDICO, RoleCode.ENFERMERIA)
  @ApiOperation({ summary: 'Registrar alerta clínica sobre paciente' })
  createAlert(@Body() dto: CreatePatientAlertDto, @CurrentUser() user: AuthUser) {
    return this.crmService.createAlert(dto, user);
  }
}
