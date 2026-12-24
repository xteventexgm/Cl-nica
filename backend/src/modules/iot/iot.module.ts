import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { IotSseService } from './iot-sse.service';
import { IotController } from './iot.controller';
import { IotService } from './iot.service';

@Module({
  imports: [IdentityModule],
  controllers: [IotController],
  providers: [IotService, IotSseService],
  exports: [IotService, IotSseService],
})
export class IotModule {}
