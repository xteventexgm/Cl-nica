import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { CabinetStatus, RoleCode } from '@prisma/client';
import {
  IsArray,
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  MinLength,
} from 'class-validator';

export class DevTokenDto {
  @ApiProperty({ example: 'enfermeria.norte@clinicasantalucia.ec' })
  @IsEmail()
  email!: string;
}

export class CreateBranchDto {
  @ApiProperty({ example: 'sede-centro' })
  @IsString()
  @MinLength(2)
  code!: string;

  @ApiProperty({ example: 'Clínica Santa Lucía — Sede Centro' })
  @IsString()
  @MinLength(3)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string;
}

export class CreateCabinetDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty({ example: 'gab-03' })
  @IsString()
  code!: string;

  @ApiProperty({ example: 'Gabinete Emergencias' })
  @IsString()
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  location?: string;

  @ApiPropertyOptional({ default: 2 })
  @IsOptional()
  @IsNumber()
  tempMinC?: number;

  @ApiPropertyOptional({ default: 8 })
  @IsOptional()
  @IsNumber()
  tempMaxC?: number;
}

export class UpdateCabinetStatusDto {
  @ApiProperty({ enum: CabinetStatus })
  @IsEnum(CabinetStatus)
  status!: CabinetStatus;
}

export class CreateUserDto {
  @ApiProperty()
  @IsString()
  oidcSub!: string;

  @ApiProperty()
  @IsEmail()
  email!: string;

  @ApiProperty()
  @IsString()
  fullName!: string;

  @ApiProperty({ enum: RoleCode })
  @IsEnum(RoleCode)
  role!: RoleCode;

  @ApiPropertyOptional({ default: false })
  @IsOptional()
  @IsBoolean()
  isGlobalScope?: boolean;

  @ApiProperty({ type: [String] })
  @IsArray()
  @IsString({ each: true })
  branchIds!: string[];
}

export class UpdateSettingDto {
  @ApiProperty({ example: '60' })
  @IsString()
  value!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;
}
