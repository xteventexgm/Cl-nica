import { Injectable, MessageEvent, OnModuleInit } from '@nestjs/common';
import { filter, map, Observable, Subject } from 'rxjs';
import { RedisService } from '../../common/redis.service';

export interface SseAlertEnvelope {
  branchId: string;
  branchCode?: string;
  eventType: string;
  severity: string;
  message: string;
  data: Record<string, unknown>;
  timestamp: string;
}

const SSE_CHANNEL = 'sig:iot:sse';

@Injectable()
export class IotSseService implements OnModuleInit {
  private readonly stream$ = new Subject<SseAlertEnvelope>();

  constructor(private readonly redis: RedisService) {}

  async onModuleInit(): Promise<void> {
    if (process.env.NODE_ENV === 'test') return;
    try {
      const sub = this.redis.createSubscriber();
      await sub.connect();
      await sub.subscribe(SSE_CHANNEL);
      sub.on('message', (_channel, raw) => {
        try {
          const parsed = JSON.parse(raw) as SseAlertEnvelope;
          this.stream$.next(parsed);
        } catch {
          // ignorar payload malformado
        }
      });
    } catch {
      // Degradación controlada: funciona con Subject en proceso si Redis Pub/Sub no responde
    }
  }

  async emit(envelope: SseAlertEnvelope): Promise<void> {
    this.stream$.next(envelope);
    await this.redis.publish(SSE_CHANNEL, JSON.stringify(envelope));
  }

  subscribeForBranches(allowedBranchIds?: string[]): Observable<MessageEvent> {
    return this.stream$.asObservable().pipe(
      filter((evt) => !allowedBranchIds || allowedBranchIds.includes(evt.branchId)),
      map(
        (evt): MessageEvent => ({
          type: evt.eventType,
          data: evt,
        }),
      ),
    );
  }
}
