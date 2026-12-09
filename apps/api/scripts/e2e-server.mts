/**
 * Servidor de l'API per als tests de Playwright (`pnpm e2e`).
 *
 * - Amb DATABASE_URL a l'entorn (CI, contenidor de servei): hi aplica les migracions.
 * - Sense (local, sense Docker): fa servir un clúster embegut propi (.data/postgres-e2e), nou a cada execució.
 *
 * Hi carrega el seed i arrenca l'API compilada (dist/main.js) amb el correu en memòria (ADR-019).
 */
import { spawn } from 'node:child_process';
import { startTestDb } from './embedded-db.mjs';
import { apiDir, runPrisma } from './prisma-cli.mjs';

const external = process.env['DATABASE_URL'];
const db = external
  ? { url: external, stop: async (): Promise<void> => undefined }
  : await startTestDb('e2e');
if (external) {
  runPrisma(['migrate', 'deploy'], db.url, true);
}
// Dades de demostració (usuaris, textos legals): els tests de Playwright hi entren.
runPrisma(['db', 'seed'], db.url, true);

const api = spawn(process.execPath, ['dist/main.js'], {
  cwd: apiDir,
  stdio: 'inherit',
  // Tots els tests surten de la mateixa IP: els límits per IP es proven als tests de l'API.
  env: {
    ...process.env,
    DATABASE_URL: db.url,
    MAIL_TRANSPORT: 'memory',
    AUTH_RATE_LIMIT_PER_MINUTE: '1000',
    RATE_LIMIT_PER_MINUTE: '100000',
  },
});

let stopping = false;
async function shutdown(code: number): Promise<void> {
  if (stopping) return;
  stopping = true;
  api.kill();
  await db.stop();
  process.exit(code);
}

api.on('exit', (code) => void shutdown(code ?? 0));
for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void shutdown(0));
}
