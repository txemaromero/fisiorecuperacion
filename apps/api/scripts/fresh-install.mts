/**
 * Assaig d'una instal·lació nova (ADR-082): el recorregut de «Puesta en marcha» de docs/DEPLOY.md,
 * de la BD buida fins que el pacient veu la sessió d'avui.
 *
 *   pnpm --filter @e-rehab/api build
 *   pnpm --filter @e-rehab/api fresh-install
 *
 * - Fa servir el build (`dist/`), com el contenidor: la CLI compilada (ADR-078) i l'API.
 * - Dues BD noves al mateix servidor: la «preproducció» (migracions i seed), d'on surt el paquet de
 *   contingut, i la instal·lació (només migracions, com en producció). Amb DATABASE_URL (CI) es creen
 *   en aquell servidor (l'usuari necessita CREATEDB; la BD de la URL no es toca); sense, en un
 *   clúster embegut propi (.data/postgres-install).
 * - Correu en memòria i fitxers en un directori temporal. En acabar ho esborra tot.
 * - Surt amb 1 si alguna comprovació falla, amb les últimes línies del registre de l'API.
 */
import type {
  AuthUser,
  BoUserView,
  CatalogTreatmentDetail,
  CatalogZone,
  LegalDocumentSummary,
  LoginResponse,
  MeResponse,
  MeSummary,
  TotpEnableResponse,
  TotpSetupResponse,
} from '@e-rehab/shared';
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Secret, TOTP } from 'otpauth';
import pg from 'pg';
import {
  buildDatabaseUrl,
  findFreePort,
  parseDatabaseUrl,
  startTestDb,
  type RunningDb,
} from './embedded-db.mjs';
import { apiDir, runPrisma } from './prisma-cli.mjs';

const PASSWORD = 'una-contrasenya-llarga-de-prova';
const ADMIN = 'coordinacio@centre.test';
const PHYSIO = 'fisio@centre.test';
const EDITOR = 'editora@centre.test';
const PATIENT = 'pacient@centre.test';
const DATABASES = { preprod: 'erehab_fresh_preprod', install: 'erehab_fresh_install' };

const say = (line = ''): void => void process.stdout.write(`${line}\n`);
let failures = 0;
function check(label: string, passed: boolean, detail = ''): boolean {
  say(`${passed ? '✔' : '✖'} ${label}${detail ? ` — ${detail}` : ''}`);
  if (!passed) failures++;
  return passed;
}
const step = (title: string): void => say(`\n== ${title}`);
/** Un valor imprescindible per continuar: si no hi és, l'assaig s'atura aquí. */
function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Falta ${what}`);
  return value;
}

if (!existsSync(join(apiDir, 'dist', 'cli', 'main.js'))) {
  console.error('Cal el build: pnpm --filter @e-rehab/api build');
  process.exit(1);
}

const work = mkdtempSync(join(tmpdir(), 'erehab-fresh-install-'));
const packageDir = join(work, 'paquet');
const port = await findFreePort();
const base = `http://localhost:${port}`;

/** Entorn d'una instal·lació: la seva BD i els seus fitxers; la resta, valors de desenvolupament. */
function installationEnv(database: string, storageDir: string, server: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    DATABASE_URL: buildDatabaseUrl({ ...parseDatabaseUrl(server), database }),
    NODE_ENV: 'development',
    API_PORT: String(port),
    JOBS_ENABLED: 'false',
    MAIL_TRANSPORT: 'memory',
    PUSH_DRIVER: 'none',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_DIR: join(work, storageDir),
    MEDIA_PUBLIC_BASE_URL: base,
    RATE_LIMIT_PER_MINUTE: '100000',
    AUTH_RATE_LIMIT_PER_MINUTE: '100000',
  };
}

/**
 * Una ordre de la CLI compilada. Asíncrona a propòsit: amb `spawnSync` el bucle d'esdeveniments queda
 * aturat i `fetch` reutilitza després una connexió que l'API ja ha tancat (ECONNRESET).
 */
function cli(
  env: NodeJS.ProcessEnv,
  ...args: string[]
): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['dist/cli/main.js', ...args], { cwd: apiDir, env });
    let out = '';
    child.stdout.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on('data', (chunk: Buffer) => (out += chunk.toString()));
    child.on('error', reject);
    child.on('close', (code) => {
      const text = out.trim();
      if (text) say(text.replace(/^/gm, '   '));
      resolve({ code, out: text });
    });
  });
}

interface HttpOptions {
  body?: unknown;
  token?: string;
  locale?: string;
}
async function http<T>(
  method: string,
  path: string,
  { body, token, locale }: HttpOptions = {},
): Promise<{ status: number; data: T }> {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'e-rehab',
      ...(token && { Authorization: `Bearer ${token}` }),
      ...(locale && { 'Accept-Language': locale }),
    },
    ...(body !== undefined && { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, data: (text ? JSON.parse(text) : null) as T };
}

/** El testimoni d'un enllaç del correu (`/dev/mailbox`, només amb MAIL_TRANSPORT=memory). */
async function mailToken(to: string, link: string): Promise<string> {
  const pattern = new RegExp(`${link}\\?token=([A-Za-z0-9_-]+)`);
  for (let attempt = 0; attempt < 40; attempt++) {
    const { data } = await http<{ text: string }[]>(
      'GET',
      `/dev/mailbox?to=${encodeURIComponent(to)}`,
    );
    const token = data.map((mail) => pattern.exec(mail.text)?.[1]).find(Boolean);
    if (token) return token;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Cap correu per a ${to} amb ${link}`);
}

/** Primer accés d'un professional: contrasenya amb l'enllaç del correu i alta del TOTP. */
async function professionalSession(email: string): Promise<string> {
  const reset = await http('POST', '/auth/password/reset', {
    body: { token: await mailToken(email, '/restablir-contrasenya'), password: PASSWORD },
  });
  check(
    `${email}: tria la contrasenya amb l'enllaç del correu`,
    reset.status < 300,
    `HTTP ${reset.status}`,
  );
  const login = await http<LoginResponse>('POST', '/auth/login', {
    body: { email, password: PASSWORD },
  });
  check(`${email}: l'inici de sessió demana el segon factor`, login.data.kind === 'mfa');
  const mfaToken = must(login.data.kind === 'mfa' ? login.data.mfaToken : null, 'el mfaToken');
  const setup = await http<TotpSetupResponse>('POST', '/auth/totp/setup', { body: { mfaToken } });
  const code = new TOTP({ secret: Secret.fromBase32(setup.data.secret) }).generate();
  const enabled = await http<TotpEnableResponse>('POST', '/auth/totp/enable', {
    body: { mfaToken, code },
  });
  check(
    `${email}: dona d'alta el TOTP i obre la sessió`,
    enabled.status < 300,
    `HTTP ${enabled.status}`,
  );
  return must(enabled.data.accessToken, `la sessió de ${email}`);
}

async function createDatabases(server: string): Promise<void> {
  const client = new pg.Client({ connectionString: server });
  await client.connect();
  try {
    for (const name of Object.values(DATABASES)) {
      await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await client.query(`CREATE DATABASE "${name}"`);
    }
  } finally {
    await client.end();
  }
}

async function dropDatabases(server: string): Promise<void> {
  const client = new pg.Client({ connectionString: server });
  await client.connect();
  try {
    for (const name of Object.values(DATABASES)) {
      await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
    }
  } finally {
    await client.end();
  }
}

const external = process.env['DATABASE_URL'];
let embedded: RunningDb | undefined;
let server = '';
let api: ChildProcess | undefined;
const apiLog = join(work, 'api.log');

try {
  step('0. Bases de dades noves');
  embedded = external ? undefined : await startTestDb('install');
  server = external ?? must(embedded?.url, 'el clúster embegut');
  await createDatabases(server);
  const preprod = installationEnv(DATABASES.preprod, 'preproduccio', server);
  const install = installationEnv(DATABASES.install, 'instal-lacio', server);
  runPrisma(['migrate', 'deploy'], must(preprod['DATABASE_URL'], 'la URL'), true);
  runPrisma(['db', 'seed'], must(preprod['DATABASE_URL'], 'la URL'), true, preprod);
  check('preproducció: migracions i seed', true);
  runPrisma(['migrate', 'deploy'], must(install['DATABASE_URL'], 'la URL'), true);
  check('instal·lació: migrate deploy en una BD buida', true);

  step('1. check en la instal·lació buida');
  const empty = await cli(install, 'check');
  check(
    'acaba amb error (codi 1) i diu què falta',
    empty.code === 1 && empty.out.includes('Falten textos legals'),
  );

  step('2. admin:create');
  check(
    'crea el primer ADMIN',
    (await cli(install, 'admin:create', '--email', ADMIN, '--name', 'Coordinació')).code === 0,
  );

  step("3. Arrenca l'API de la instal·lació");
  const log = openSync(apiLog, 'w');
  api = spawn(process.execPath, ['dist/main.js'], {
    cwd: apiDir,
    env: install,
    stdio: ['ignore', log, log],
  });
  let up = false;
  for (let attempt = 0; attempt < 120 && !up; attempt++) {
    up = await fetch(`${base}/health`).then(
      (r) => r.ok,
      () => false,
    );
    if (!up) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  if (!check("l'API respon a /health", up)) throw new Error("L'API no ha arrencat");

  step("4. L'ADMIN entra i dona d'alta els professionals");
  // El correu d'admin:create l'ha enviat el procés de la CLI (en memòria, aquí es perd): es demana
  // l'enllaç amb «He oblidat la contrasenya», el camí que indica DEPLOY.md si caduca.
  await http('POST', '/auth/password/forgot', { body: { email: ADMIN } });
  const adminToken = await professionalSession(ADMIN);
  const newUser = (email: string, fullName: string, role: string) =>
    http<BoUserView>('POST', '/bo/users', {
      token: adminToken,
      body: { email, fullName, role, ...(role === 'PHYSIO' && { collegiateNumber: '08-12345' }) },
    });
  const physio = await newUser(PHYSIO, 'Laia Fisio', 'PHYSIO');
  const editor = await newUser(EDITOR, 'Núria Editora', 'CONTENT_EDITOR');
  check(
    'crea un fisioterapeuta i una editora',
    physio.status === 201 && editor.status === 201,
    `HTTP ${physio.status}/${editor.status}`,
  );
  const physioToken = await professionalSession(PHYSIO);
  await professionalSession(EDITOR);

  step('5. content:export a la preproducció');
  check(
    'exporta el paquet',
    (await cli(preprod, 'content:export', '--out', packageDir)).code === 0,
  );
  const manifest = JSON.parse(readFileSync(join(packageDir, 'manifest.json'), 'utf8')) as {
    zones: unknown[];
    treatments: unknown[];
    legal: { type: string; locale: string }[];
  };

  step('6. content:import a la instal·lació');
  const importArgs = [
    'content:import',
    '--from',
    packageDir,
    '--author',
    EDITOR,
    '--validator',
    PHYSIO,
  ];
  const strict = await cli(install, ...importArgs, '--dry-run');
  check(
    'sense --allow-demo, rebutja el contingut de demostració',
    strict.code === 1 && strict.out.includes('marca de demostració'),
  );
  const dry = await cli(install, ...importArgs, '--dry-run', '--allow-demo');
  check('--dry-run mostra el pla sense escriure', dry.code === 0 && dry.out.includes('Simulació'));
  const real = await cli(install, ...importArgs, '--allow-demo');
  check('importa el paquet', real.code === 0 && real.out.includes('Importació feta'));

  step('7. check després de la posada en marxa');
  check('sense errors (només avisos de demostració)', (await cli(install, 'check')).code === 0);

  step('8. Un pacient es registra amb els textos legals importats');
  const legal = await http<LegalDocumentSummary[]>('GET', '/legal?locale=ca');
  const legalTypes = new Set(manifest.legal.filter((d) => d.locale === 'ca').map((d) => d.type));
  check(
    'els textos legals del paquet estan publicats',
    legal.data.length === legalTypes.size && legalTypes.size > 0,
    `${legal.data.length}`,
  );
  const documentId = (type: string) =>
    must(legal.data.find((d) => d.type === type)?.id, `el text ${type}`);
  const register = await http('POST', '/auth/register', {
    body: {
      email: PATIENT,
      password: PASSWORD,
      fullName: 'Pau Pacient',
      birthDate: '1990-05-10',
      locale: 'es',
      consents: [
        { type: 'INFORMED', granted: true, documentId: documentId('INFORMED_CONSENT') },
        { type: 'TERMS', granted: true, documentId: documentId('TERMS') },
        { type: 'PRIVACY', granted: true, documentId: documentId('PRIVACY') },
        { type: 'HEALTH_DATA', granted: true, documentId: documentId('HEALTH_DATA') },
        { type: 'ANALYTICS', granted: false },
        { type: 'MARKETING', granted: false },
      ],
    },
  });
  check('registre acceptat', register.status < 300, `HTTP ${register.status}`);
  const verified = await http('POST', '/auth/verify-email', {
    body: { token: await mailToken(PATIENT, '/verificar-email') },
  });
  check('confirma el correu', verified.status < 300, `HTTP ${verified.status}`);
  const login = await http<LoginResponse>('POST', '/auth/login', {
    body: { email: PATIENT, password: PASSWORD },
  });
  const patientToken = must(
    login.data.kind === 'session' ? login.data.accessToken : null,
    'la sessió del pacient',
  );
  check('inicia la sessió', true);
  const me = await http<MeResponse>('GET', '/me', { token: patientToken });
  const patient: AuthUser = must(me.data.user, 'el perfil del pacient');

  step("9. El catàleg importat, en l'idioma del pacient");
  const zonesCa = await http<CatalogZone[]>('GET', '/catalog/zones', { locale: 'ca' });
  const zonesEs = await http<CatalogZone[]>('GET', '/catalog/zones', { locale: 'es' });
  check(
    'totes les zones del paquet estan publicades',
    zonesCa.data.length === manifest.zones.length && manifest.zones.length > 0,
    `${zonesCa.data.length}`,
  );
  check(
    'en castellà, amb els noms traduïts',
    zonesEs.data.length === zonesCa.data.length &&
      zonesEs.data.some((z, i) => z.name !== zonesCa.data[i]?.name),
    zonesEs.data.map((z) => z.name).join(', '),
  );

  step("10. L'ADMIN assigna el fisioterapeuta i el fisio crea un pla amb un tractament importat");
  const assigned = await http('PUT', `/bo/patients/${patient.id}/physio`, {
    token: adminToken,
    body: { physioId: physio.data.id },
  });
  check('assigna el fisioterapeuta', assigned.status === 200, `HTTP ${assigned.status}`);
  const treatments = await http<{ id: string }[]>(
    'GET',
    '/bo/catalog/treatments?status=PUBLISHED',
    { token: physioToken },
  );
  check(
    'els tractaments del paquet estan publicats',
    treatments.data.length === manifest.treatments.length,
    `${treatments.data.length}`,
  );
  const treatmentId = must(treatments.data[0]?.id, 'un tractament publicat');
  const today = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid' }).format(new Date());
  // Només es generen sessions posteriors a ara: a les 23:59 n'hi ha avui gairebé sempre.
  const plan = await http('POST', '/bo/plans', {
    token: physioToken,
    body: {
      patientId: patient.id,
      startDate: today,
      goal: 'Prova de la instal·lació',
      phases: [
        { treatmentId, durationDays: 14, weekdays: [1, 2, 3, 4, 5, 6, 7], suggestedTime: '23:59' },
      ],
    },
  });
  check('crea el pla', plan.status === 201, `HTTP ${plan.status}`);

  step('11. El pacient veu la sessió i el vídeo');
  const summary = await http<MeSummary>('GET', '/me/summary', {
    token: patientToken,
    locale: 'es',
  });
  const session = must(summary.data.today[0] ?? summary.data.next, 'la sessió del pla');
  const detail = await http<CatalogTreatmentDetail>('GET', `/catalog/treatments/${treatmentId}`, {
    locale: 'es',
  });
  check(
    'la sessió surt a Inici, amb el nom en castellà',
    session.treatment.id === treatmentId && session.treatment.name === detail.data.name,
    `${session.localDate} ${session.localTime} · ${session.treatment.name}`,
  );
  const video = must(
    detail.data.exercises.find((e) => e.video?.sizeBytes)?.video,
    'un vídeo importat',
  );
  const download = await fetch(video.url);
  const bytes = (await download.arrayBuffer()).byteLength;
  check(
    'el vídeo importat es descarrega sencer',
    download.ok && bytes === video.sizeBytes,
    `${bytes} bytes`,
  );
  // Subtítols (ADR-083): tots els idiomes del paquet, servits com a WebVTT.
  const subtitles = detail.data.exercises.find((e) => e.subtitles.length > 0)?.subtitles ?? [];
  const vtt = subtitles.find((s) => s.locale === 'es');
  const subtitle = vtt ? await fetch(vtt.url) : null;
  const subtitleText = subtitle ? await subtitle.text() : '';
  check(
    'els subtítols importats es descarreguen com a WebVTT',
    subtitles.length > 0 &&
      subtitle?.ok === true &&
      (subtitle.headers.get('content-type') ?? '').startsWith('text/vtt') &&
      subtitleText.startsWith('WEBVTT'),
    subtitles.map((s) => s.locale).join(', '),
  );
} catch (error) {
  failures++;
  say(
    `✖ Error inesperat: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
} finally {
  if (api && api.exitCode === null && api.signalCode === null) {
    const exited = new Promise((resolve) => api?.once('exit', resolve));
    api.kill();
    await exited;
  }
  if (failures > 0 && existsSync(apiLog)) {
    say("\n-- Últimes línies del registre de l'API:");
    say(readFileSync(apiLog, 'utf8').trim().split(/\r?\n/).slice(-30).join('\n'));
  }
  if (server) {
    await dropDatabases(server).catch((error: unknown) =>
      say(`(no s'han pogut esborrar les BD: ${String(error)})`),
    );
  }
  await embedded?.stop();
  rmSync(work, { recursive: true, force: true });
  say(`\n${failures === 0 ? 'TOT CORRECTE' : `${failures} COMPROVACIÓ(NS) HAN FALLAT`}`);
  process.exitCode = failures === 0 ? 0 : 1;
}
