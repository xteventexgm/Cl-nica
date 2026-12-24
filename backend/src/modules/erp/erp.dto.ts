import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { WastageCause } from '@prisma/client';
import {
  IsBoolean,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';

export class CreateProductDto {
  @ApiProperty({ example: 'MED-MID-015' })
  @IsString()
  sku!: string;

  @ApiProperty({ example: 'Midazolam 15 mg/3 mL Ampolla' })
  @IsString()
  name!: string;

  @ApiProperty({ example: 'ANESTESICO_CONTROLADO' })
  @IsString()
  category!: string;

  @ApiProperty({ example: 'AMPOLLA' })
  @IsString()
  unitOfMeasure!: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isControlled?: boolean;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  requiresColdChain?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  tempMinC?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber()
  tempMaxC?: number;

  @ApiProperty({ example: 12.5 })
  @IsNumber()
  @Min(0)
  unitCostUsd!: number;

  @ApiProperty({ example: 25.0 })
  @IsNumber()
  @Min(0)
  unitPriceUsd!: number;

  @ApiPropertyOptional({ default: 10 })
  @IsOptional()
  @IsInt()
  @Min(0)
  minStockThreshold?: number;

  @ApiPropertyOptional({ default: 30 })
  @IsOptional()
  @IsInt()
  @Min(1)
  reorderQuantity?: number;
}

export class CreateBatchDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty()
  @IsString()
  cabinetId!: string;

  @ApiProperty()
  @IsString()
  productId!: string;

  @ApiProperty({ example: 'LOT-2026-NEW-01' })
  @IsString()
  batchNumber!: string;

  @ApiProperty({ example: '2027-06-30T00:00:00Z' })
  @IsDateString()
  expiresAt!: string;

  @ApiProperty({ example: 25 })
  @IsInt()
  @Min(1)
  quantityInitial!: number;

  @ApiProperty({ example: 24.0 })
  @IsNumber()
  @Min(0)
  unitCostUsd!: number;
}

export class CreateWastageDto {
  @ApiProperty()
  @IsString()
  batchId!: string;

  @ApiProperty({ example: 2 })
  @IsInt()
  @Min(1)
  quantity!: number;

  @ApiProperty({ enum: WastageCause })
  @IsEnum(WastageCause)
  cause!: WastageCause;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}
