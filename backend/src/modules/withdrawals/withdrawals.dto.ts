import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WithdrawalOrigin } from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateWithdrawalItemDto {
  @ApiProperty()
  @IsString()
  batchId!: string;

  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateWithdrawalDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty()
  @IsString()
  cabinetId!: string;

  @ApiPropertyOptional({ description: 'Omitir para disparar Regla R1 (retiro sin expediente)' })
  @IsOptional()
  @IsString()
  encounterId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  specialistId?: string;

  @ApiPropertyOptional({ enum: WithdrawalOrigin, default: WithdrawalOrigin.WEB })
  @IsOptional()
  @IsEnum(WithdrawalOrigin)
  origin?: WithdrawalOrigin;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ type: [CreateWithdrawalItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateWithdrawalItemDto)
  items!: CreateWithdrawalItemDto[];
}

export class LinkEncounterDto {
  @ApiProperty()
  @IsString()
  encounterId!: string;
}

export class CloseWithdrawalItemUsageDto {
  @ApiProperty()
  @IsString()
  withdrawalItemId!: string;

  @ApiProperty({ example: 1, description: 'Cantidad efectivamente utilizada; la diferencia regresa al inventario' })
  @IsInt()
  @Min(0)
  quantityUsed!: number;
}

export class CloseWithdrawalDto {
  @ApiPropertyOptional({ type: [CloseWithdrawalItemUsageDto] })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CloseWithdrawalItemUsageDto)
  usages?: CloseWithdrawalItemUsageDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class RejectWithdrawalDto {
  @ApiProperty({ example: 'Retiro cancelado antes de uso clínico' })
  @IsString()
  reason!: string;
}
