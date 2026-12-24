import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { UploadDocumentDto } from './documents.dto';
import { DocumentsService } from './documents.service';

@ApiTags('Documents (MinIO S3 + SHA-256)')
@ApiBearerAuth()
@Controller('documents')
export class DocumentsController {
  constructor(private readonly documentsService: DocumentsService) {}

  @Post()
  @Roles(
    RoleCode.MEDICO,
    RoleCode.ENFERMERIA,
    RoleCode.FARMACIA,
    RoleCode.FACTURACION,
    RoleCode.GERENCIA,
  )
  @ApiOperation({ summary: 'Cargar evidencia documental a MinIO con registro SHA-256' })
  upload(@Body() dto: UploadDocumentDto, @CurrentUser() user: AuthUser) {
    return this.documentsService.upload(dto, user);
  }

  @Get()
  @Roles(
    RoleCode.MEDICO,
    RoleCode.ENFERMERIA,
    RoleCode.FARMACIA,
    RoleCode.FACTURACION,
    RoleCode.GERENCIA,
    RoleCode.AUDITORIA,
  )
  @ApiOperation({ summary: 'Listar evidencias documentales por entidad y sede' })
  list(
    @CurrentUser() user: AuthUser,
    @Query('entityType') entityType?: string,
    @Query('entityId') entityId?: string,
    @Query('branchId') branchId?: string,
  ) {
    return this.documentsService.list(user, entityType, entityId, branchId);
  }

  @Get(':id/download-url')
  @Roles(
    RoleCode.MEDICO,
    RoleCode.ENFERMERIA,
    RoleCode.FARMACIA,
    RoleCode.FACTURACION,
    RoleCode.GERENCIA,
    RoleCode.AUDITORIA,
  )
  @ApiOperation({ summary: 'Generar URL firmada temporal (5 min) con verificación SHA-256' })
  getDownloadUrl(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.documentsService.getDownloadUrl(id, user);
  }
}
