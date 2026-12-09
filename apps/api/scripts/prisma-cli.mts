import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';

export const apiDir = resolve(import.meta.dirname, '..');

/**
 * Executa la CLI de Prisma amb el mateix Node (sense dependre d'una shell) contra `databaseUrl`.
 * `env` afegeix variables per al procés (p. ex., l'emmagatzematge del seed).
 */
export function runPrisma(
  args: string[],
  databaseUrl: string,
  quiet = false,
  env: NodeJS.ProcessEnv = {},
): void {
  const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd: apiDir,
    stdio: quiet ? 'pipe' : 'inherit',
    encoding: 'utf8',
    env: { ...process.env, ...env, DATABASE_URL: databaseUrl, PRISMA_HIDE_UPDATE_MESSAGE: '1' },
  });
  if (result.status !== 0) {
    throw new Error(
      `prisma ${args.join(' ')} ha fallat (${result.status})\n${result.stdout ?? ''}${result.stderr ?? ''}`,
    );
  }
}
