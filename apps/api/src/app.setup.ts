import { HttpStatus, INestApplication, ValidationError, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, type OpenAPIObject, SwaggerModule } from '@nestjs/swagger';
import { APP_NAME, ApiErrorCode } from '@e-rehab/shared';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import type { ErrorRequestHandler, Express } from 'express';
import helmet from 'helmet';
import { ChatIoAdapter } from './chat/chat-io.adapter';
import { ApiException } from './common/api-exception';
import { ApiExceptionFilter } from './common/api-exception.filter';
import { requestLocale } from './common/locale';
import type { Env } from './config/env';

export const SWAGGER_PATH = 'api/docs';

/** Camps invàlids i restriccions incomplertes, en un format pla per als clients. */
function flattenErrors(errors: ValidationError[], parent = ''): Record<string, string[]> {
  return errors.reduce<Record<string, string[]>>((acc, error) => {
    const path = parent ? `${parent}.${error.property}` : error.property;
    if (error.constraints) acc[path] = Object.keys(error.constraints);
    return { ...acc, ...flattenErrors(error.children ?? [], path) };
  }, {});
}

/**
 * Errors dels parsers del cos (abans d'arribar a Nest): també en el format `ApiErrorBody`.
 * Un cos massa gran → 413; un JSON mal format → 400.
 */
const bodyParserErrors: ErrorRequestHandler = (error: { type?: string }, req, res, next) => {
  const exception =
    error?.type === 'entity.too.large'
      ? new ApiException(HttpStatus.PAYLOAD_TOO_LARGE, ApiErrorCode.PAYLOAD_TOO_LARGE, {
          ca: 'La petició és massa gran',
          es: 'La petición es demasiado grande',
          en: 'The request is too large',
        })
      : error?.type === 'entity.parse.failed'
        ? new ApiException(HttpStatus.BAD_REQUEST, ApiErrorCode.VALIDATION_FAILED, {
            ca: 'El cos de la petició no és un JSON vàlid',
            es: 'El cuerpo de la petición no es un JSON válido',
            en: 'The request body is not valid JSON',
          })
        : null;
  if (!exception) {
    next(error);
    return;
  }
  res.status(exception.getStatus()).json(exception.bodyFor(requestLocale(req)));
};

/** Document OpenAPI de l'API (el publica `/api/docs` i l'exporta `pnpm openapi`). */
export function createOpenApiDocument(app: INestApplication, version: string): OpenAPIObject {
  return SwaggerModule.createDocument(
    app,
    new DocumentBuilder()
      .setTitle(`${APP_NAME} API`)
      .setDescription(
        'API REST de la plataforma de tele-fisioteràpia Fisiorecuperación (vegeu docs/API.md).',
      )
      .setVersion(version)
      .addBearerAuth()
      .build(),
  );
}

/** La documentació OpenAPI es publica si `API_DOCS_ENABLED` ho diu o, per defecte, fora de producció. */
export function apiDocsEnabled(config: ConfigService<Env, true>): boolean {
  return (
    config.get('API_DOCS_ENABLED', { infer: true }) ??
    config.get('NODE_ENV', { infer: true }) !== 'production'
  );
}

/**
 * Configuració transversal de l'aplicació. La comparteixen `main.ts` i els tests e2e
 * perquè els tests exercitin exactament la mateixa pila de middlewares.
 */
export function configureApp(app: INestApplication): INestApplication {
  const config = app.get<ConfigService<Env, true>>(ConfigService);

  const proxyHops = config.get('TRUST_PROXY', { infer: true });
  if (proxyHops > 0) {
    // Darrere de nginx (i potser d'un balancejador): la IP del client (auditoria, límit de peticions)
    // ve de X-Forwarded-For, saltant-se aquests proxys.
    (app.getHttpAdapter().getInstance() as Express).set('trust proxy', proxyHops);
  }
  app.use(helmet());
  // Límit explícit dels cossos (ADR-067): els fitxers no hi passen (pujada directa, ADR-027).
  const limit = config.get('JSON_BODY_LIMIT', { infer: true });
  const express = app as NestExpressApplication;
  express.useBodyParser('json', { limit });
  express.useBodyParser('urlencoded', { limit, extended: true });
  app.use(bodyParserErrors);
  app.use(cookieParser());
  app.enableCors({
    origin: config.get('CORS_ORIGINS', { infer: true }),
    credentials: true,
  });
  app.useWebSocketAdapter(
    new ChatIoAdapter(
      app,
      config.get('CORS_ORIGINS', { infer: true }),
      config.get('DATABASE_URL', { infer: true }),
    ),
  );
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) =>
        new ApiException(
          HttpStatus.BAD_REQUEST,
          ApiErrorCode.VALIDATION_FAILED,
          { ca: 'Dades no vàlides', es: 'Datos no válidos', en: 'Invalid data' },
          {
            fields: flattenErrors(errors),
          },
        ),
    }),
  );
  app.useGlobalFilters(new ApiExceptionFilter());
  app.enableShutdownHooks();

  if (!apiDocsEnabled(config)) return app;
  SwaggerModule.setup(
    SWAGGER_PATH,
    app,
    createOpenApiDocument(app, config.get('APP_VERSION', { infer: true })),
  );

  return app;
}
