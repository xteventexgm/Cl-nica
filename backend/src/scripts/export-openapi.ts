import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as fs from 'fs';
import * as path from 'path';
import { AppModule } from '../app.module';

async function exportOpenApi() {
  process.env.NODE_ENV = 'test';
  process.env.OTEL_ENABLED = 'false';
  process.env.SKIP_DB_CONNECT = 'true';

  const app = await NestFactory.create(AppModule, { logger: false });
  app.setGlobalPrefix('api/v1');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));

  const swaggerConfig = new DocumentBuilder()
    .setTitle('SIG Clínica Santa Lucía — API de Dominio')
    .setDescription('Contrato oficial OpenAPI 3.1 (/api/v1) para Equipos 1, 2B y 3.')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();

  const document = SwaggerModule.createDocument(app, swaggerConfig);
  const outPath = path.resolve(__dirname, '../../../docs/api/openapi.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(document, null, 2), 'utf8');
  console.log(`OpenAPI 3.1 spec exported to ${outPath}`);
  await app.close();
  process.exit(0);
}

void exportOpenApi();
