import { ApiProperty } from '@nestjs/swagger';
import { IsBase64, IsIn, IsString, MinLength } from 'class-validator';

export const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'image/png',
  'image/jpeg',
  'text/csv',
  'application/json',
] as const;

export class UploadDocumentDto {
  @ApiProperty()
  @IsString()
  branchId!: string;

  @ApiProperty({ example: 'WastageRecord' })
  @IsString()
  entityType!: string;

  @ApiProperty()
  @IsString()
  entityId!: string;

  @ApiProperty({ example: 'acta-merma-001.pdf' })
  @IsString()
  @MinLength(3)
  fileName!: string;

  @ApiProperty({ enum: ALLOWED_MIME_TYPES, example: 'application/pdf' })
  @IsIn(ALLOWED_MIME_TYPES)
  mimeType!: string;

  @ApiProperty({ description: 'Contenido del archivo codificado en Base64 (máx 10 MB)' })
  @IsBase64()
  contentBase64!: string;
}
