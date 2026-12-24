import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class ApprovalDecisionDto {
  @ApiPropertyOptional({ example: 'Aprobado tras verificación de acta y trazabilidad' })
  @IsOptional()
  @IsString()
  notes?: string;
}
