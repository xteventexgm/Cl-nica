import {
  BadRequestException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import {
  AlertSeverity,
  BatchStatus,
  CabinetStatus,
  CommandStatus,
  DeviceStatus,
  MovementType,
  Prisma,
  ReplenishmentStatus,
  ReplenishmentTrigger,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import { AuthUser } from '../../common/types/auth-user.type';
import {
  assertBranchAccess,
  resolveAuthorizedBranchIds,
} from '../../common/utils/branch-scope.util';
import { PrismaService } from '../../database/prisma.service';
import { enqueueOutboxEvent } from '../../messaging/outbox.helper';
import { RabbitMqService } from '../../messaging/rabbitmq.service';
import { IdentityService } from '../identity/identity.service';
import {
  buildCabinetLockTopic,
  evaluateTemperatureTelemetry,
} from './iot-rules.policy';
import { IotSseService } from './iot-sse.service';
import {
  CabinetLockCommandDto,
  IngestDeviceOfflineDto,
  IngestTemperatureOutOfRangeDto,
} from './iot.dto';

@Injectable()
export class IotService implements OnModuleInit {
  private readonly logger = new Logger(IotService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rabbitMq: RabbitMqService,
    private readonly sse: IotSseService,
    private readonly identityService: IdentityService,
  ) {}

  onModuleInit(): void {
    this.rabbitMq.registerConsumer(async (routingKey, payload, messageId) => {
      if (routingKey === 'iot.temperature.out_of_range') {
        await this.processTemperatureTelemetry({
          msgId: String(payload.msg_id || messageId || randomUUID()),
          deviceId: String(payload.device_id || ''),
          valorC: Number(payload.valor_c),
          humedadPct: payload.humedad_pct !== undefined ? Number(payload.humedad_pct) : undefined,
          ts: String(payload.ts || new Date().toISOString()),
        });
      } else if (routingKey === 'iot.device.offline') {
        await this.processDeviceOffline({
          msgId: String(payload.msg_id || messageId || randomUUID()),
          deviceId: String(payload.device_id || ''),
          reason: typeof payload.reason === 'string' ? payload.reason : 'LWT / Heartbeat timeout',
          ts: String(payload.ts || new Date().toISOString()),
        });
      }
    });
  }

  async listDevices(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.iotDevice.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        branch: { select: { id: true, code: true, name: true } },
        cabinet: { select: { id: true, code: true, name: true, status: true, isLocked: true } },
      },
      orderBy: { deviceId: 'asc' },
    });
  }

  async listAlerts(user: AuthUser, branchId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.iotAlert.findMany({
      where: branchIds ? { branchId: { in: branchIds } } : undefined,
      include: {
        branch: { select: { id: true, code: true } },
        cabinet: { select: { id: true, code: true, name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
  }

  async listTelemetry(user: AuthUser, branchId?: string, deviceId?: string) {
    const branchIds = resolveAuthorizedBranchIds(user, branchId);
    return this.prisma.iotTelemetry.findMany({
      where: {
        ...(branchIds ? { branchId: { in: branchIds } } : {}),
        ...(deviceId ? { deviceId } : {}),
      },
      orderBy: { ts: 'desc' },
      take: 100,
    });
  }

  /**
   * Comando idempotente de bloqueo/desbloqueo de gabinete hacia Equipo 1 (QoS 1).
   * Tópico oficial v2.0: clinic/csl/<sede>/<gab>/cmd/bloqueo
   */
  async sendLockCommand(dto: CabinetLockCommandDto, user: AuthUser, traceId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const cabinet = await tx.cabinet.findUniqueOrThrow({
        where: { id: dto.cabinetId },
        include: { branch: true },
      });
      assertBranchAccess(user, cabinet.branchId);

      const cmdId = `CMD-${randomUUID()}`;
      const topic = buildCabinetLockTopic(cabinet.branch.code, cabinet.code);
      const isLocking = dto.accion === 'bloquear';

      const command = await tx.iotCommand.create({
        data: {
          cmdId,
          branchId: cabinet.branchId,
          cabinetId: cabinet.id,
          action: dto.accion,
          reason: dto.motivo,
          status: CommandStatus.SENT,
          requestedById: user.id,
          sentAt: new Date(),
        },
      });

      await tx.cabinet.update({
        where: { id: cabinet.id },
        data: {
          isLocked: isLocking,
          status: isLocking ? CabinetStatus.LOCKED : CabinetStatus.ONLINE,
        },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'IotCommand',
        aggregateId: command.id,
        eventType: 'IotCabinetLockCommand',
        routingKey: 'iot.cabinet.command',
        traceId,
        payload: {
          topic,
          qos: 1,
          mqttPayload: {
            cmd_id: cmdId,
            accion: dto.accion,
            motivo: dto.motivo,
            ts: new Date().toISOString(),
          },
          branchId: cabinet.branchId,
          cabinetId: cabinet.id,
        },
      });

      return { command, topic };
    });
  }

  /**
   * Ingesta/consumo idempotente de telemetría térmica y Regla R3 (TemperatureOutOfRange):
   * - Deduplica por (device_id, msg_id)
   * - Detecta is_late (telemetría tardía tras reconexión)
   * - Si está fuera del rango clínico [TEMP_MIN_C, TEMP_MAX_C]:
   *   1. Persiste alerta R3 con latencia
   *   2. Coloca lotes de cadena de frío del gabinete en CUARENTENA (ERP)
   *   3. Genera alerta de reposición automática CUARENTENA_IOT (SCM)
   *   4. Emite notificación SSE en tiempo real para la sede
   */
  async processTemperatureTelemetry(dto: IngestTemperatureOutOfRangeDto, traceId?: string) {
    const device = await this.prisma.iotDevice.findUniqueOrThrow({
      where: { deviceId: dto.deviceId },
      include: { branch: true, cabinet: true },
    });

    const minC = await this.identityService.getNumberSetting(
      'TEMP_MIN_C',
      Number(device.cabinet.tempMinC),
    );
    const maxC = await this.identityService.getNumberSetting(
      'TEMP_MAX_C',
      Number(device.cabinet.tempMaxC),
    );

    const tsDate = new Date(dto.ts);
    const receivedAt = new Date();
    const evaluation = evaluateTemperatureTelemetry({
      valueC: dto.valorC,
      humidityPct: dto.humedadPct,
      ts: tsDate,
      receivedAt,
      minClinicalC: minC,
      maxClinicalC: maxC,
    });

    if (!evaluation.valid) {
      throw new BadRequestException({
        code: evaluation.reason,
        message: `Telemetría inválida rechazada: ${evaluation.reason}`,
      });
    }

    // Idempotencia por (deviceId, msgId)
    const duplicate = await this.prisma.iotTelemetry.findUnique({
      where: { deviceId_msgId: { deviceId: device.deviceId, msgId: dto.msgId } },
    });
    if (duplicate) {
      return { deduplicated: true, telemetryId: duplicate.id, quarantinedBatches: [] };
    }

    const result = await this.prisma.$transaction(async (tx) => {
      const telemetry = await tx.iotTelemetry.create({
        data: {
          deviceId: device.deviceId,
          branchId: device.branchId,
          cabinetId: device.cabinetId,
          msgId: dto.msgId,
          metricType: 'temp',
          valueNumeric: dto.valorC,
          secondaryNumeric: dto.humedadPct,
          payload: dto as unknown as Prisma.InputJsonValue,
          ts: tsDate,
          receivedAt,
          isLate: evaluation.isLate,
        },
      });

      await tx.iotDevice.update({
        where: { id: device.id },
        data: { status: DeviceStatus.ONLINE, lastSeenAt: receivedAt },
      });

      if (!evaluation.outOfClinicalRange) {
        return {
          deduplicated: false,
          telemetryId: telemetry.id,
          isLate: evaluation.isLate,
          ruleTriggered: null,
          quarantinedBatches: [] as string[],
          replenishmentAlertsCreated: 0,
        };
      }

      const latencyMs = Math.max(0, receivedAt.getTime() - tsDate.getTime());
      const alert = await tx.iotAlert.create({
        data: {
          branchId: device.branchId,
          cabinetId: device.cabinetId,
          deviceId: device.deviceId,
          ruleCode: 'R3',
          eventType: 'TemperatureOutOfRange',
          severity: AlertSeverity.CRITICAL,
          message: `Regla R3: Temperatura ${dto.valorC} °C fuera de rango [${minC}–${maxC} °C] en ${device.cabinet.code} (${device.branch.code})`,
          payload: {
            msgId: dto.msgId,
            valorC: dto.valorC,
            humedadPct: dto.humedadPct,
            minC,
            maxC,
            isLate: evaluation.isLate,
          },
          latencyMs,
        },
      });

      // Acción automática en ERP: poner en CUARENTENA todos los lotes refrigerados disponibles en este gabinete
      const coldBatches = await tx.inventoryBatch.findMany({
        where: {
          cabinetId: device.cabinetId,
          status: BatchStatus.DISPONIBLE,
          quantityAvailable: { gt: 0 },
          product: { requiresColdChain: true },
        },
        include: { product: true },
      });

      const quarantinedBatchIds: string[] = [];
      const affectedProductIds = new Set<string>();

      for (const batch of coldBatches) {
        await tx.inventoryBatch.update({
          where: { id: batch.id },
          data: {
            status: BatchStatus.CUARENTENA,
            quarantineReason: `Regla R3 IoT: Excursión térmica ${dto.valorC} °C (msg ${dto.msgId})`,
          },
        });
        await tx.inventoryMovement.create({
          data: {
            branchId: device.branchId,
            cabinetId: device.cabinetId,
            batchId: batch.id,
            productId: batch.productId,
            type: MovementType.CUARENTENA,
            quantityDelta: 0,
            balanceAfter: batch.quantityAvailable,
            unitCostUsd: batch.unitCostUsd,
            referenceType: 'IotAlert',
            referenceId: alert.id,
            notes: `Cuarentena automática por alerta térmica ${dto.valorC} °C`,
          },
        });
        quarantinedBatchIds.push(batch.id);
        affectedProductIds.add(batch.productId);
      }

      // Acción automática en SCM: generar alerta de reposición CUARENTENA_IOT si el stock útil cae
      let replenishmentAlertsCreated = 0;
      for (const productId of affectedProductIds) {
        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product) continue;

        const remaining = await tx.inventoryBatch.aggregate({
          where: {
            branchId: device.branchId,
            productId,
            status: BatchStatus.DISPONIBLE,
            expiresAt: { gt: receivedAt },
          },
          _sum: { quantityAvailable: true },
        });
        const currentAvailable = remaining._sum.quantityAvailable ?? 0;

        await tx.replenishmentAlert.create({
          data: {
            branchId: device.branchId,
            productId,
            triggerSource: ReplenishmentTrigger.CUARENTENA_IOT,
            currentAvailable,
            minThreshold: product.minStockThreshold,
            suggestedQty: product.reorderQuantity,
            status: ReplenishmentStatus.ABIERTA,
            referenceEventId: alert.id,
          },
        });
        replenishmentAlertsCreated += 1;
      }

      await enqueueOutboxEvent(tx, {
        aggregateType: 'IotAlert',
        aggregateId: alert.id,
        eventType: 'TemperatureOutOfRange',
        routingKey: 'iot.temperature.quarantine_applied',
        traceId,
        payload: {
          alertId: alert.id,
          branchId: device.branchId,
          branchCode: device.branch.code,
          cabinetId: device.cabinetId,
          cabinetCode: device.cabinet.code,
          valorC: dto.valorC,
          quarantinedBatchIds,
          replenishmentAlertsCreated,
        },
      });

      return {
        deduplicated: false,
        telemetryId: telemetry.id,
        alertId: alert.id,
        isLate: evaluation.isLate,
        ruleTriggered: 'R3',
        quarantinedBatches: quarantinedBatchIds,
        replenishmentAlertsCreated,
      };
    });

    if (result.ruleTriggered === 'R3') {
      await this.sse.emit({
        branchId: device.branchId,
        branchCode: device.branch.code,
        eventType: 'TemperatureOutOfRange',
        severity: AlertSeverity.CRITICAL,
        message: `Alerta R3: ${dto.valorC} °C en ${device.cabinet.code} (${result.quarantinedBatches.length} lote(s) en cuarentena)`,
        data: result,
        timestamp: new Date().toISOString(),
      });
    }

    return result;
  }

  /**
   * Regla R4 (DeviceOffline): marca dispositivo y gabinete en OFFLINE (modo degradado manual) y emite SSE.
   */
  async processDeviceOffline(dto: IngestDeviceOfflineDto, traceId?: string) {
    const consumerName = 'iot-device-offline';
    const existing = await this.prisma.processedEvent.findUnique({
      where: { eventId_consumerName: { eventId: dto.msgId, consumerName } },
    });
    if (existing) {
      return { deduplicated: true };
    }

    const device = await this.prisma.iotDevice.findUniqueOrThrow({
      where: { deviceId: dto.deviceId },
      include: { branch: true, cabinet: true },
    });

    const alert = await this.prisma.$transaction(async (tx) => {
      await tx.processedEvent.create({
        data: { eventId: dto.msgId, consumerName },
      });

      await tx.iotDevice.update({
        where: { id: device.id },
        data: { status: DeviceStatus.OFFLINE },
      });

      await tx.cabinet.update({
        where: { id: device.cabinetId },
        data: { status: CabinetStatus.OFFLINE },
      });

      const created = await tx.iotAlert.create({
        data: {
          branchId: device.branchId,
          cabinetId: device.cabinetId,
          deviceId: device.deviceId,
          ruleCode: 'R4',
          eventType: 'DeviceOffline',
          severity: AlertSeverity.WARNING,
          message: `Regla R4: Dispositivo ${device.deviceId} sin conexión (${dto.reason || 'LWT/timeout'}). Gabinete habilitado en modo contingencia manual.`,
          payload: dto as unknown as Prisma.InputJsonValue,
          latencyMs: Math.max(0, Date.now() - new Date(dto.ts).getTime()),
        },
      });

      await enqueueOutboxEvent(tx, {
        aggregateType: 'IotAlert',
        aggregateId: created.id,
        eventType: 'DeviceOffline',
        routingKey: 'iot.device.offline_recorded',
        traceId,
        payload: {
          alertId: created.id,
          deviceId: device.deviceId,
          branchId: device.branchId,
          cabinetId: device.cabinetId,
          degradedMode: 'MANUAL_CONTINGENCY',
        },
      });

      return created;
    });

    this.logger.warn(`Device ${device.deviceId} marked OFFLINE (R4)`);
    await this.sse.emit({
      branchId: device.branchId,
      branchCode: device.branch.code,
      eventType: 'DeviceOffline',
      severity: AlertSeverity.WARNING,
      message: alert.message,
      data: { alertId: alert.id, deviceId: device.deviceId, cabinetId: device.cabinetId },
      timestamp: new Date().toISOString(),
    });

    return { deduplicated: false, alert };
  }
}
