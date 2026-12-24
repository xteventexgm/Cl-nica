import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { Public } from '../../common/decorators/public.decorator';
import { HealthService } from './health.service';

@ApiTags('Health')
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Public()
  @Get('live')
  @ApiOperation({ summary: 'Sonda de vida (liveness) del backend' })
  live() {
    return this.healthService.live();
  }

  @Public()
  @Get('ready')
  @ApiOperation({
    summary: 'Sonda de disponibilidad (readiness) validando PostgreSQL, Redis, RabbitMQ, EMQX y MinIO',
  })
  async ready(@Res() res: Response) {
    const report = await this.healthService.ready();
    const statusCode =
      report.status === 'down' ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.OK;
    return res.status(statusCode).json(report);
  }
}
