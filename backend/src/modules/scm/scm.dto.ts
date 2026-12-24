import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEmail,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';

export class CreateSupplierDto {
  @ApiProperty({ example: 'PROV-MED-02' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'Importadora Biomédica Andina S.A.' })
  @IsString()
  name!: string;

  @ApiProperty({ example: '0998765432001' })
  @IsString()
  taxId!: string;

  @ApiProperty({ example: 'ventas@biomedica.example.invalid' })
  @IsEmail()
  contactEmail!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  contactPhone?: string;

  @ApiPropertyOptional({ default: 5 })
  @IsOptional()
  @IsInt()
  @Min(1)
  leadTimeDays?: number;
}

export class CreatePoItemDto {
  @ApiProperty()
  @IsString()
  productId!: string;

  @ApiProperty({ example: 20 })
  @IsInt()
  @Min(1)
  quantityOrdered!: number;

  @ApiProperty({ example: 24.0 })
  @IsNumber()
  @Min(0)
  unitCostUsd!: number;
}

export class CreatePurchaseOrderDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty()
  @IsString()
  supplierId!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedDelivery?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({ description: 'Opcional: ID de alerta de reposición asociada' })
  @IsOptional()
  @IsString()
  replenishmentAlertId?: string;

  @ApiProperty({ type: [CreatePoItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreatePoItemDto)
  items!: CreatePoItemDto[];
}

export class ReceivePoItemDto {
  @ApiProperty()
  @IsString()
  purchaseOrderItemId!: string;

  @ApiProperty()
  @IsString()
  cabinetId!: string;

  @ApiProperty({ example: 'LOT-REC-2026-01' })
  @IsString()
  batchNumber!: string;

  @ApiProperty({ example: '2027-09-30T00:00:00Z' })
  @IsDateString()
  expiresAt!: string;

  @ApiProperty({ example: 20 })
  @IsInt()
  @Min(1)
  quantityReceived!: number;
}

export class ReceivePurchaseOrderDto {
  @ApiPropertyOptional({ example: 4.5, description: 'Temperatura medida al ingreso (°C)' })
  @IsOptional()
  @IsNumber()
  arrivalTempC?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ type: [ReceivePoItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReceivePoItemDto)
  items!: ReceivePoItemDto[];
}
