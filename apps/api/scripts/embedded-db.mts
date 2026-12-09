/**
 * PostgreSQL local sense Docker (ADR-015), amb els binaris de PostgreSQL 18 del paquet `embedded-postgres`.
 *
 * Els clústers es creen una sola vegada (`initdb` és lent a Windows) i s'arrenquen i s'aturen amb `pg_ctl`,
 * que deixa el servidor en segon pla sense canonades obertes cap al procés de Node:
 *
 * - `ensureDevDb` / `stopDevDb`: BD de desenvolupament a `.data/postgres` (com un `docker compose up -d`).
 * - `startTestDb`: BD dels tests e2e a `.data/postgres-test`, en un port lliure. Les migracions s'apliquen
 *   a una BD plantilla per hash de `prisma/migrations` i cada execució en clona una còpia nova.
 */
import EmbeddedPostgres from 'embedded-postgres';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer } from 'node:net';
import { dirname, join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { apiDir, runPrisma } from './prisma-cli.mjs';

export interface DbCredentials {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export interface RunningDb {
  url: string;
  stop(): Promise<void>;
}

export const repoRoot = join(apiDir, '..', '..');
export const dataRoot = join(repoRoot, '.data');

/** Paràmetres de connexió a partir d'una URL `postgresql://`. */
export function parseDatabaseUrl(url: string): DbCredentials {
  const parsed = new URL(url);
  return {
    host: parsed.hostname,
    port: Number(parsed.port || 5432),
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    database: parsed.pathname.replace(/^\//, ''),
  };
}

export function buildDatabaseUrl({ host, port, user, password, database }: DbCredentials): string {
  return `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${host}:${port}/${database}`;
}

export function isPortFree(port: number, host = '127.0.0.1'): Promise<boolean> {
  return new Promise((resolve) => {
    const server = createServer()
      .once('error', () => resolve(false))
      .once('listening', () => server.close(() => resolve(true)))
      .listen(port, host);
  });
}

export function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer()
      .once('error', reject)
      .listen(0, '127.0.0.1', () => {
        const address = server.address();
        server.close(() =>
          typeof address === 'object' && address
            ? resolve(address.port)
            : reject(new Error('No free port')),
        );
      });
  });
}

/** Crea el clúster (initdb) si encara no existeix. */
async function initCluster(dataDir: string, creds: DbCredentials): Promise<void> {
  if (existsSync(join(dataDir, 'PG_VERSION'))) return;
  mkdirSync(dirname(dataDir), { recursive: true });
  await new EmbeddedPostgres({
    databaseDir: dataDir,
    port: creds.port,
    user: creds.user,
    password: creds.password,
    authMethod: 'scram-sha-256',
    persistent: true,
    autoRehydrateSymlinks: true,
    initdbFlags: ['--encoding=UTF8', '--locale=C'],
    onLog: () => undefined,
    onError: () => undefined,
  }).initialise();
}

/** Ruta de `pg_ctl` del paquet de binaris de la plataforma (dependència d'`embedded-postgres`). */
async function pgCtlPath(): Promise<string> {
  const platformPackage =
    process.platform === 'win32'
      ? `@embedded-postgres/windows-${process.arch}`
      : `@embedded-postgres/${process.platform}-${process.arch}`;
  // createRequire i no import.meta.resolve: el module runner de Vitest no admet aquest últim.
  const fromEmbedded = createRequire(createRequire(import.meta.url).resolve('embedded-postgres'));
  const binaries = (await import(pathToFileURL(fromEmbedded.resolve(platformPackage)).href)) as {
    pg_ctl: string;
  };
  return binaries.pg_ctl;
}

/**
 * Executa `pg_ctl`. La sortida va a un fitxer i no a una canonada: el servidor que arrenca `pg_ctl start`
 * hereta els descriptors i, amb canonades, `spawnSync` esperaria que es tanquessin (és a dir, per sempre).
 */
async function pgCtl(dataDir: string, args: string[]): Promise<{ ok: boolean; output: string }> {
  const outputFile = `${dataDir}.pg_ctl.log`;
  const fd = openSync(outputFile, 'w');
  try {
    const result = spawnSync(await pgCtlPath(), [...args, '--pgdata', dataDir], {
      stdio: ['ignore', fd, fd],
      env: { ...process.env, LC_MESSAGES: 'C' },
      windowsHide: true,
    });
    return { ok: result.status === 0, output: readFileSync(outputFile, 'utf8').trim() };
  } finally {
    closeSync(fd);
  }
}

async function startCluster(dataDir: string, port: number): Promise<void> {
  const { ok, output } = await pgCtl(dataDir, [
    'start',
    '--log',
    `${dataDir}.log`,
    '--options',
    `-p ${port}`,
    '--wait',
    '--timeout',
    '60',
  ]);
  if (!ok) {
    throw new Error(`No s'ha pogut arrencar PostgreSQL (${dataDir}):\n${output}`);
  }
}

async function stopCluster(dataDir: string): Promise<string> {
  return (await pgCtl(dataDir, ['stop', '--mode', 'fast', '--wait'])).output;
}

async function withClient<T>(
  creds: DbCredentials,
  fn: (client: pg.Client) => Promise<T>,
): Promise<T> {
  const client = new pg.Client({ ...creds, database: 'postgres' });
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

const ident = (name: string): string => `"${name.replaceAll('"', '""')}"`;

async function databaseExists(client: pg.Client, name: string): Promise<boolean> {
  const { rowCount } = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
  return Boolean(rowCount);
}

async function ensureDatabase(creds: DbCredentials): Promise<void> {
  await withClient(creds, async (client) => {
    if (!(await databaseExists(client, creds.database))) {
      await client.query(`CREATE DATABASE ${ident(creds.database)}`);
    }
  });
}

/** Hash del contingut de les migracions: si canvia, la plantilla es torna a crear. */
function migrationsHash(): string {
  const dir = join(apiDir, 'prisma', 'migrations');
  const hash = createHash('sha256');
  const walk = (current: string): void => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        walk(path);
      } else {
        hash.update(relative(dir, path)).update(readFileSync(path));
      }
    }
  };
  walk(dir);
  return hash.digest('hex').slice(0, 16);
}

/**
 * Arrenca (si cal) la BD persistent de desenvolupament. Si el port ja és ocupat, entén que ja hi ha
 * un PostgreSQL en marxa (el d'una execució anterior o el de docker compose).
 */
export async function ensureDevDb(creds: DbCredentials): Promise<'started' | 'running'> {
  const dataDir = join(dataRoot, 'postgres');
  if (await isPortFree(creds.port)) {
    await initCluster(dataDir, creds);
    await startCluster(dataDir, creds.port);
    await ensureDatabase(creds);
    return 'started';
  }
  await ensureDatabase(creds);
  return 'running';
}

export function stopDevDb(): Promise<string> {
  return stopCluster(join(dataRoot, 'postgres'));
}

/**
 * BD per a tests, nova a cada execució i amb totes les migracions aplicades.
 * Cada consumidor (Vitest, Playwright, l'assaig d'instal·lació) fa servir el seu clúster perquè es
 * puguin executar alhora.
 */
export async function startTestDb(
  cluster: 'test' | 'e2e' | 'install' = 'test',
): Promise<RunningDb> {
  const dataDir = join(dataRoot, `postgres-${cluster}`);
  const database = `erehab_${cluster}`;
  const creds: DbCredentials = {
    host: 'localhost',
    port: await findFreePort(),
    user: 'erehab',
    password: 'erehab_test_password',
    database,
  };
  await initCluster(dataDir, creds);
  // Si una execució anterior es va interrompre (p. ex., Playwright mata l'arbre de processos),
  // el servidor pot seguir en marxa en un altre port: s'atura abans de tornar-lo a arrencar.
  if ((await pgCtl(dataDir, ['status'])).ok) {
    await stopCluster(dataDir);
  }
  await startCluster(dataDir, creds.port);
  const stop = async (): Promise<void> => {
    await stopCluster(dataDir);
  };

  try {
    const template = `erehab_tpl_${migrationsHash()}`;
    await withClient(creds, async (client) => {
      const stale = await client.query<{ datname: string }>(
        "SELECT datname FROM pg_database WHERE datname LIKE 'erehab\\_tpl\\_%' AND datname <> $1",
        [template],
      );
      for (const { datname } of stale.rows) {
        await client.query(`DROP DATABASE ${ident(datname)} WITH (FORCE)`);
      }
      if (!(await databaseExists(client, template))) {
        await client.query(`CREATE DATABASE ${ident(template)}`);
        try {
          runPrisma(
            ['migrate', 'deploy'],
            buildDatabaseUrl({ ...creds, database: template }),
            true,
          );
        } catch (error) {
          await client.query(`DROP DATABASE ${ident(template)} WITH (FORCE)`);
          throw error;
        }
      }
      await client.query(`DROP DATABASE IF EXISTS ${ident(database)} WITH (FORCE)`);
      await client.query(`CREATE DATABASE ${ident(database)} TEMPLATE ${ident(template)}`);
    });
  } catch (error) {
    await stop();
    throw error;
  }

  return { url: buildDatabaseUrl(creds), stop };
}
