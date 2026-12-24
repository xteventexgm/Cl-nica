import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength, MinLength } from 'class-validator';

export class AskAiDto {
  @ApiProperty({ example: '¿Cuál es el capital en riesgo y el cumplimiento térmico IoT en sede-norte?' })
  @IsString()
  @MinLength(4)
  @MaxLength(600)
  question!: string;

  @ApiPropertyOptional({ description: 'Opcional: ID de sede específica dentro de las sedes autorizadas' })
  @IsOptional()
  @IsString()
  branchId?: string;
}
