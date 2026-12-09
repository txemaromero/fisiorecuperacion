/**
 * Exporta el document OpenAPI a `apps/api/openapi.json` (no es versiona; docs/API.md).
 *
 *   pnpm --filter @e-rehab/api openapi
 *
 * Fa servir el build (`dist/`, amb les metadades del plugin de Swagger). L'aplicació es crea però no
 * s'inicialitza (`init`): no es connecta a la BD ni arrenca les tasques programades.
 */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type { NestFactory as Factory } from '@nestjs/core';

const require = createRequire(import.meta.url);
const apiDir = join(import.meta.dirname, '..');
// L'esquema de l'entorn es valida en carregar el mòdul: n'hi ha prou amb una URL qualsevol.
process.env['DATABASE_URL'] ??= 'postgresql://openapi:openapi@localhost:5432/openapi';
process.env['NODE_ENV'] ??= 'development';

// Amb `require`, com el build: un `import` carregaria una altra còpia de @nestjs/core (ESM).
const { NestFactory } = require('@nestjs/core') as { NestFactory: typeof Factory };
const { AppModule } = require(join(apiDir, 'dist/app.module.js')) as { AppModule: object };
const { createOpenApiDocument } = require(join(apiDir, 'dist/app.setup.js')) as {
  createOpenApiDocument: (app: unknown, version: string) => unknown;
};

const app = await NestFactory.create(AppModule as never, { logger: ['error', 'warn'] });
const document = createOpenApiDocument(app, process.env['APP_VERSION'] ?? '0.0.0');
const target = join(apiDir, 'openapi.json');
writeFileSync(target, `${JSON.stringify(document, null, 2)}\n`);
await app.close();
process.stdout.write(`OpenAPI escrit a ${target}\n`);
