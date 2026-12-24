import {
  Body,
  Controller,
  Get,
  MessageEvent,
  Post,
  Query,
  Req,
  Sse,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { Observable } from 'rxjs';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { resolveAuthorizedBranchIds } from '../../common/utils/branch-scope.util';
import { IotSseService } from './iot-sse.service';
import {
  CabinetLockCommandDto,
  IngestDeviceOfflineDto,
  IngestTemperatureOutOfRangeDto,
} from './iot.dto';
import { IotService } from './iot.service';

@ApiTags('IoT & Real-Time SSE')
@ApiBearerAuth()
@Controller('iot')
export class IotController {
  constructor(
    private readonly iotService: IotService,
    private readonly sseService: IotSseService,
  ) {}

  @Get('devices')
  @ApiOperation({ summary: 'Listar dispositivos IoT y estado de conectividad por sede' })
  listDevices(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.iotService.listDevices(user, branchId);
  }

  @Get('telemetry')
  @ApiOperation({ summary: 'Consultar telemetría histórica IoT por sede o dispositivo' })
  listTelemetry(
    @CurrentUser() user: AuthUser,
    @Query('branchId') branchId?: string,
    @Query('deviceId') deviceId?: string,
  ) {
    return this.iotService.listTelemetry(user, branchId, deviceId);
  }

  @Get('alerts')
  @ApiOperation({ summary: 'Listar alertas IoT (R3 temperatura, R4 offline)' })
  listAlerts(@CurrentUser() user: AuthUser, @Query('branchId') branchId?: string) {
    return this.iotService.listAlerts(user, branchId);
  }

  @Post('commands/lock')
  @Roles(RoleCode.FARMACIA, RoleCode.GERENCIA, RoleCode.ADMIN_TI)
  @ApiOperation({
    summary: 'Enviar comando idempotente cmd/bloqueo (QoS 1) a un gabinete de seguridad',
  })
  sendLockCommand(
    @Body() dto: CabinetLockCommandDto,
    @CurrentUser() user: AuthUser,
    @Req() req: { traceId?: string },
  ) {
    return this.iotService.sendLockCommand(dto, user, req.traceId);
  }

  @Post('events/temperature')
  @Roles(RoleCode.ADMIN_TI, RoleCode.FARMACIA, RoleCode.GERENCIA)
  @ApiOperation({
    summary:
      'Ingerir evento térmico (misma lógica idempotente del consumidor RabbitMQ R3 → cuarentena ERP + alerta SCM)',
  })
  ingestTemperature(
    @Body() dto: IngestTemperatureOutOfRangeDto,
    @Req() req: { traceId?: string },
  ) {
    return this.iotService.processTemperatureTelemetry(dto, req.traceId);
  }

  @Post('events/offline')
  @Roles(RoleCode.ADMIN_TI, RoleCode.FARMACIA, RoleCode.GERENCIA)
  @ApiOperation({
    summary: 'Registrar evento DeviceOffline (Regla R4 → modo degradado manual + SSE)',
  })
  ingestOffline(@Body() dto: IngestDeviceOfflineDto, @Req() req: { traceId?: string }) {
    return this.iotService.processDeviceOffline(dto, req.traceId);
  }

  @Sse('stream')
  @ApiOperation({ summary: 'Stream SSE en tiempo real de alertas IoT y estado filtrado por sede' })
  streamAlerts(
    @CurrentUser() user: AuthUser,
    @Query('sede') branchId?: string,
  ): Observable<MessageEvent> {
    const allowedBranchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.sseService.subscribeForBranches(allowedBranchIds);
  }
}
