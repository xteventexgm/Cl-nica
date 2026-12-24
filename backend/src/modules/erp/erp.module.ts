import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { ErpController } from './erp.controller';
import { ErpService } from './erp.service';

@Module({
  imports: [IdentityModule],
  controllers: [ErpController],
  providers: [ErpService],
  exports: [ErpService],
})
export class ErpModule {}
