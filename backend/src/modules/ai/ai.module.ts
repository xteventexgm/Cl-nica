import { Module } from '@nestjs/common';
import { AI_PROVIDER_PORT, SwappableAiProvider } from './ai-provider.port';
import { AiController } from './ai.controller';
import { AiService } from './ai.service';

@Module({
  controllers: [AiController],
  providers: [
    AiService,
    {
      provide: AI_PROVIDER_PORT,
      useClass: SwappableAiProvider,
    },
  ],
  exports: [AiService],
})
export class AiModule {}
