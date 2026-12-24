import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { CommonModule } from './common/common.module';
import { GlobalExceptionFilter } from './common/filters/http-exception.filter';
import { OidcAuthGuard } from './common/guards/auth.guard';
import { RolesGuard } from './common/guards/roles.guard';
import { AuditInterceptor } from './common/interceptors/audit.interceptor';
import { CorrelationInterceptor } from './common/interceptors/correlation.interceptor';
import { validateEnv } from './config/env.config';
import { DatabaseModule } from './database/database.module';
import { MessagingModule } from './messaging/messaging.module';
import { AiModule } from './modules/ai/ai.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { AuditModule } from './modules/audit/audit.module';
import { BillingModule } from './modules/billing/billing.module';
import { CrmModule } from './modules/crm/crm.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { ErpModule } from './modules/erp/erp.module';
import { HealthModule } from './modules/health/health.module';
import { IdentityModule } from './modules/identity/identity.module';
import { IotModule } from './modules/iot/iot.module';
import { ScmModule } from './modules/scm/scm.module';
import { WithdrawalsModule } from './modules/withdrawals/withdrawals.module';
import { WorkflowModule } from './modules/workflow/workflow.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      envFilePath: ['.env', '../.env'],
    }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        pinoHttp: {
          level: config.get<string>('NODE_ENV') === 'test' ? 'silent' : config.get<string>('LOG_LEVEL', 'info'),
          customProps: (req) => ({
            correlationId: (req as unknown as { correlationId?: string }).correlationId,
            traceId: (req as unknown as { traceId?: string }).traceId,
          }),
          redact: ['req.headers.authorization', 'req.headers.cookie'],
        },
      }),
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => [
        {
          ttl: config.get<number>('RATE_LIMIT_TTL_MS', 60000),
          limit:
            config.get<string>('NODE_ENV') === 'test'
              ? 10000
              : config.get<number>('RATE_LIMIT_MAX', 120),
        },
      ],
    }),
    ScheduleModule.forRoot(),
    DatabaseModule,
    CommonModule,
    MessagingModule,
    HealthModule,
    IdentityModule,
    CrmModule,
    ErpModule,
    WithdrawalsModule,
    BillingModule,
    ScmModule,
    WorkflowModule,
    DocumentsModule,
    AuditModule,
    IotModule,
    AnalyticsModule,
    AiModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    { provide: APP_INTERCEPTOR, useClass: CorrelationInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: OidcAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
