import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { apiDocsEnabled, configureApp, SWAGGER_PATH } from './app.setup';
import type { Env } from './config/env';

async function bootstrap(): Promise<void> {
  const app = configureApp(await NestFactory.create(AppModule));
  // En un desplegament sense tall, SIGTERM tanca l'HTTP, els sockets, l'adaptador del xat i els
  // temporitzadors abans que el contenidor s'aturi (ADR-085).
  app.enableShutdownHooks();
  const config = app.get<ConfigService<Env, true>>(ConfigService);
  const port = config.get('API_PORT', { infer: true });

  await app.listen(port);
  const docs = apiDocsEnabled(config) ? ` · OpenAPI a /${SWAGGER_PATH}` : '';
  Logger.log(`API escoltant a http://localhost:${port}${docs}`, 'Bootstrap');
}

void bootstrap();
