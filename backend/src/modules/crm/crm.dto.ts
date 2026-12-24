import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { AlertSeverity, OpportunityStage, PatientSegment } from '@prisma/client';
import {
  IsDateString,
  IsEmail,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  Min,
  MinLength,
} from 'class-validator';

export class CreatePatientDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty({ example: '0705558899' })
  @IsString()
  @MinLength(6)
  documentNumber!: string;

  @ApiProperty({ example: 'Paciente Ficticio C. Paredes' })
  @IsString()
  @MinLength(3)
  fullName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  birthDate?: string;

  @ApiPropertyOptional({ enum: PatientSegment, default: PatientSegment.ESTANDAR })
  @IsOptional()
  @IsEnum(PatientSegment)
  segment?: PatientSegment;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  allergies?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateOpportunityDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty()
  @IsString()
  patientId!: string;

  @ApiProperty({ example: 'Cirugía Ortopédica con Insumos de Alto Costo' })
  @IsString()
  title!: string;

  @ApiPropertyOptional({ enum: OpportunityStage, default: OpportunityStage.PROSPECTO })
  @IsOptional()
  @IsEnum(OpportunityStage)
  stage?: OpportunityStage;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @IsNumber()
  @Min(0)
  estimatedCostUsd?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  assignedDoctorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  expectedDate?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class UpdateOpportunityStageDto {
  @ApiProperty({ enum: OpportunityStage })
  @IsEnum(OpportunityStage)
  stage!: OpportunityStage;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreateEncounterDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty()
  @IsString()
  patientId!: string;

  @ApiProperty({ example: 'EXP-NORTE-2026-099' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'Cirugía Cardiovascular' })
  @IsString()
  procedureName!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  attendingDoctorId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;
}

export class CreatePatientAlertDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty()
  @IsString()
  patientId!: string;

  @ApiProperty({ enum: AlertSeverity, default: AlertSeverity.WARNING })
  @IsEnum(AlertSeverity)
  severity!: AlertSeverity;

  @ApiProperty({ example: 'ALERGIA_CRITICA' })
  @IsString()
  category!: string;

  @ApiProperty()
  @IsString()
  message!: string;
}
