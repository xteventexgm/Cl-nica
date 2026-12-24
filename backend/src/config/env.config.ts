import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  APP_PORT: z.coerce.number().int().positive().default(3001),
  APP_NAME: z.string().default('sig-clinica-backend'),
  API_PREFIX: z.string().default('api/v1'),

  DATABASE_URL: z.string().min(1),
  DATABASE_AI_READONLY_URL: z.string().optional(),

  REDIS_HOST: z.string().default('localhost'),
  REDIS_PORT: z.coerce.number().int().positive().default(6379),
  REDIS_PASSWORD: z.string().optional().default(''),

  RABBITMQ_URL: z.string().default('amqp://sig_mq:sig_mq_password_change_me@localhost:5672'),
  RABBITMQ_EXCHANGE: z.string().default('sig.events'),
  RABBITMQ_DLX: z.string().default('sig.events.dlx'),

  EMQX_HOST: z.string().default('localhost'),
  EMQX_MQTT_PORT: z.coerce.number().int().positive().default(1883),

  MINIO_ENDPOINT: z.string().default('http://localhost:9000'),
  MINIO_ACCESS_KEY: z.string().default('sig_minio_admin'),
  MINIO_SECRET_KEY: z.string().default('sig_minio_secret_change_me'),
  MINIO_BUCKET: z.string().default('sig-documents'),
  MINIO_REGION: z.string().default('us-east-1'),

  KEYCLOAK_ISSUER_URL: z.string().default('http://localhost:8080/realms/clinica-santa-lucia'),
  KEYCLOAK_JWKS_URI: z
    .string()
    .default('http://localhost:8080/realms/clinica-santa-lucia/protocol/openid-connect/certs'),
  KEYCLOAK_AUDIENCE: z.string().default('sig-backend'),
  AUTH_MODE: z.enum(['oidc', 'hybrid']).default('hybrid'),
  DEV_JWT_SECRET: z.string().min(16).default('dev_only_hs256_secret_min_32_chars_change_me'),

  CORS_ORIGINS: z.string().default('http://localhost:3000,http://localhost:8081,http://localhost:19006'),
  RATE_LIMIT_TTL_MS: z.coerce.number().int().positive().default(60000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(120),

  OTEL_ENABLED: z
    .string()
    .optional()
    .default('false')
    .transform((v) => v === 'true'),
  OTEL_SERVICE_NAME: z.string().default('sig-clinica-backend'),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.string().default('http://localhost:4318'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  AI_PROVIDER: z.enum(['mock', 'gemini', 'openai', 'ollama']).default('mock'),
  AI_MODEL: z.string().default('deterministic-verified-v1'),
  AI_API_KEY: z.string().optional().default(''),
  AI_TIMEOUT_MS: z.coerce.number().int().positive().default(8000),
});

export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const formatted = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${formatted}`);
  }
  return parsed.data;
}
