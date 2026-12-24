import { Global, Module } from '@nestjs/common';
import { OutboxWorker } from './outbox.worker';
import { RabbitMqService } from './rabbitmq.service';

@Global()
@Module({
  providers: [RabbitMqService, OutboxWorker],
  exports: [RabbitMqService, OutboxWorker],
})
export class MessagingModule {}
