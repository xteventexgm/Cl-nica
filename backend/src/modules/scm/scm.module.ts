import { Module } from '@nestjs/common';
import { IdentityModule } from '../identity/identity.module';
import { ScmController } from './scm.controller';
import { ScmService } from './scm.service';

@Module({
  imports: [IdentityModule],
  controllers: [ScmController],
  providers: [ScmService],
  exports: [ScmService],
})
export class ScmModule {}
