import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RoleCode } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser } from '../../common/types/auth-user.type';
import { AskAiDto } from './ai.dto';
import { AiService } from './ai.service';

@ApiTags('AI Assistant (RBAC Verificado)')
@ApiBearerAuth()
@Controller('ai')
export class AiController {
  constructor(private readonly aiService: AiService) {}

  @Post('ask')
  @ApiOperation({
    summary:
      'Consultar al Asistente Gerencial con IA (RBAC/sede aplicado en consulta SQL, citas verificables y defensa anti prompt-injection)',
  })
  ask(@Body() dto: AskAiDto, @CurrentUser() user: AuthUser) {
    return this.aiService.ask(dto, user);
  }

  @Get('logs')
  @Roles(RoleCode.GERENCIA, RoleCode.AUDITORIA, RoleCode.ADMIN_TI)
  @ApiOperation({ summary: 'Historial auditado de preguntas, herramientas ejecutadas y bloqueos de seguridad IA' })
  listLogs(@CurrentUser() user: AuthUser) {
    return this.aiService.listLogs(user);
  }
}
