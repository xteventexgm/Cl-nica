import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsNumber, IsOptional, Min } from 'class-validator';

export class BillWithdrawalDto {
  @ApiPropertyOptional({ default: 0, description: 'Tasa de IVA (ej. 0 para medicamentos exentos)' })
  @IsOptional()
  @IsNumber()
  @Min(0)
  taxRate?: number;

  @ApiPropertyOptional({
    default: false,
    description: 'Solo en development/test: simula fallo de facturación para demostrar compensación BillingFailed (§9.3)',
  })
  @IsOptional()
  @IsBoolean()
  simulateFailure?: boolean;
}
