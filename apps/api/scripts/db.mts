/**
 * BD de desenvolupament sense Docker (ADR-015).
 *
 *   pnpm db:start   → arrenca PostgreSQL en segon pla (dades a .data/postgres) i aplica les migracions
 *   pnpm db:stop    → l'atura
 *
 * Fa servir la DATABASE_URL de l'.env de l'arrel. Si el port ja és ocupat (p. ex., docker compose),
 * es limita a crear la BD si no existeix i aplicar les migracions.
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ensureDevDb, parseDatabaseUrl, repoRoot, stopDevDb } from './embedded-db.mjs';
import { runPrisma } from './prisma-cli.mjs';

const rootEnv = join(repoRoot, '.env');
if (!process.env['DATABASE_URL'] && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}
const databaseUrl =
  process.env['DATABASE_URL'] ?? 'postgresql://erehab:erehab_dev_password@localhost:5432/erehab';

const command = process.argv[2];

switch (command) {
  case 'start': {
    const creds = parseDatabaseUrl(databaseUrl);
    const state = await ensureDevDb(creds);
    console.warn(
      state === 'started'
        ? `PostgreSQL arrencat a localhost:${creds.port} (dades a .data/postgres).`
        : `Ja hi ha un PostgreSQL a localhost:${creds.port}: es fa servir aquest.`,
    );
    runPrisma(['migrate', 'deploy'], databaseUrl);
    break;
  }
  case 'stop':
    console.warn(await stopDevDb());
    break;
  default:
    console.error('Ús: db.mts <start|stop>');
    process.exit(1);
}
