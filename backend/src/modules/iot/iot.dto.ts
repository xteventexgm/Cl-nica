import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString } from 'class-validator';

export class CabinetLockCommandDto {
  @ApiProperty()
  @IsString()
  cabinetId!: string;

  @ApiProperty({ enum: ['bloquear', 'desbloquear'] })
  @IsIn(['bloquear', 'desbloquear'])
  accion!: 'bloquear' | 'desbloquear';

  @ApiProperty({ example: 'Alerta térmica R3 o auditoría de custodia' })
  @IsString()
  motivo!: string;
}

export class IngestTemperatureOutOfRangeDto {
  @ApiProperty({ example: 'msg-temp-001' })
  @IsString()
  msgId!: string;

  @ApiProperty({ example: 'csl-sede-norte-gab-01-sensor-01' })
  @IsString()
  deviceId!: string;

  @ApiProperty({ example: 14.2 })
  @IsNumber()
  valorC!: number;

  @ApiPropertyOptional({ example: 62.5 })
  @IsOptional()
  @IsNumber()
  humedadPct?: number;

  @ApiProperty({ example: '2026-12-24T15:00:00Z' })
  @IsDateString()
  ts!: string;
}

export class IngestDeviceOfflineDto {
  @ApiProperty({ example: 'msg-offline-001' })
  @IsString()
  msgId!: string;

  @ApiProperty({ example: 'csl-sede-norte-gab-01-sensor-01' })
  @IsString()
  deviceId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  reason?: string;

  @ApiProperty({ example: '2026-12-24T15:05:00Z' })
  @IsDateString()
  ts!: string;
}
