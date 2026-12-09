import type { TestProject } from 'vitest/node';
import { startTestDb } from '../scripts/embedded-db.mjs';
import { runPrisma } from '../scripts/prisma-cli.mjs';

declare module 'vitest' {
  export interface ProvidedContext {
    databaseUrl: string;
  }
}

/**
 * BD per als tests e2e de l'API: la de `TEST_DATABASE_URL` si existeix (CI: contenidor de servei nou,
 * on s'apliquen les migracions) o una de PostgreSQL embegut, nova i ja migrada (local, sense Docker;
 * ADR-015). Entre fitxers de test es buiden les taules.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const external = process.env['TEST_DATABASE_URL'];
  let stop = async (): Promise<void> => undefined;
  let url: string;

  if (external) {
    runPrisma(['migrate', 'deploy'], external, true);
    url = external;
  } else {
    const db = await startTestDb('test');
    url = db.url;
    stop = db.stop;
  }

  project.provide('databaseUrl', url);
  return stop;
}
