/**
 * Autodiagnòstic de l'app nativa (ADR-080). Només a la versió de prova de la CI (`ER_SELFTEST`): en
 * arrencar a l'emulador o al simulador, comprova les peces que depenen del dispositiu i escriu una
 * línia `ER_SELFTEST {…}` al registre. Mai no llança excepcions: cada error queda a l'informe.
 *
 * Aquest mòdul es carrega amb `import()` i no importa res de l'app (només tipus): el que necessita li
 * arriba a `SelfTestDeps` (`native-selftest-deps.ts`). Si n'importés res, esbuild partiria el paquet
 * inicial en més fragments i pesaria uns 4 kB més per a tothom.
 */
import type { LocalDb } from '../offline/local-db';

export interface SelfTestReport {
  ok: boolean;
  platform: string;
  /** `crypto.subtle` xifra i desxifra (AES-GCM). */
  webCrypto: boolean;
  /** Keychain (iOS) o Keystore (Android): desar, llegir i esborrar. */
  secureStorage: boolean;
  /** Com desa `LocalDb` a IndexedDB: xifrat, en clar o només a la memòria (ADR-076). */
  localDb: 'encrypted' | 'plain' | 'memory' | 'error';
  /** `Filesystem` i la purga de `Cache/exports` (ADR-076). */
  files: boolean;
  /** La primera pantalla s'ha pintat (`er:ready`). */
  ready: boolean;
  errors: string[];
  /** Mil·lisegons de cada prova (el primer accés al Keystore d'un emulador en fred és lent). */
  timings: Record<string, number>;
}

/** El que el diagnòstic fa servir de l'app (ho munta `nativeSelfTestDeps`). */
export interface SelfTestDeps {
  db: LocalDb;
  platform: () => string;
  /** Desa, llegeix i esborra una clau a l'emmagatzematge segur; retorna el valor llegit. */
  secureRoundTrip: (key: string, value: string) => Promise<unknown>;
  /** El registre tal com és a IndexedDB, sense passar per `LocalDb` (undefined si no hi és). */
  readRaw: (key: string, store?: 'kv' | 'attachments') => Promise<unknown>;
  /** Escriu un fitxer a `Cache/exports`, el purga i diu si encara hi és. */
  savedFileSurvivesPurge: (name: string, text: string) => Promise<boolean>;
  isReady: () => boolean;
}

export const SELFTEST_PREFIX = 'ER_SELFTEST';
const KEY = 'er.selftest';
/** Prou marge per a un emulador sense acceleració gràfica: és una prova de funcionament, no de temps. */
const STEP_TIMEOUT_MS = 30_000;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`temps esgotat (${STEP_TIMEOUT_MS / 1000} s)`)),
          STEP_TIMEOUT_MS,
        );
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function runNativeSelfTest(
  deps: SelfTestDeps,
  options: { readyTimeoutMs?: number } = {},
): Promise<SelfTestReport> {
  const errors: string[] = [];
  const timings: Record<string, number> = {};
  const marker = `er-selftest-${Math.random().toString(36).slice(2)}`;
  const step = async <T>(label: string, run: () => Promise<T>, failed: T): Promise<T> => {
    const start = performance.now();
    try {
      return await withTimeout(run());
    } catch (error) {
      errors.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
      return failed;
    } finally {
      timings[label] = Math.round(performance.now() - start);
    }
  };

  const webCrypto = await step('webCrypto', () => checkWebCrypto(marker), false);
  const secureStorage = await step(
    'secureStorage',
    async () => (await deps.secureRoundTrip(KEY, marker)) === marker,
    false,
  );
  const localDb = await step('localDb', () => checkLocalDb(deps, marker), 'error' as const);
  const files = await step(
    'files',
    async () => {
      if (await deps.savedFileSurvivesPurge('selftest.txt', marker)) {
        throw new Error('purgeSavedFiles no ha esborrat el fitxer');
      }
      return true;
    },
    false,
  );
  const ready = await waitForReady(deps, options.readyTimeoutMs ?? 15_000);
  if (!ready) errors.push('ready: la primera pantalla no ha arribat a pintar-se');

  return {
    ok: webCrypto && secureStorage && localDb === 'encrypted' && files && ready,
    platform: deps.platform(),
    webCrypto,
    secureStorage,
    localDb,
    files,
    ready,
    errors,
    timings,
  };
}

/** Executa el diagnòstic i n'escriu el resultat en una sola línia (la llegeix la CI). */
export async function reportNativeSelfTest(
  deps: SelfTestDeps,
  // eslint-disable-next-line no-console -- la CI llegeix aquesta línia del registre nadiu (ADR-080)
  log: (line: string) => void = (line) => console.info(line),
): Promise<SelfTestReport> {
  const report = await runNativeSelfTest(deps);
  log(`${SELFTEST_PREFIX} ${JSON.stringify(report)}`);
  return report;
}

async function checkWebCrypto(marker: string): Promise<boolean> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('crypto.subtle no hi és');
  const key = await subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(marker),
  );
  const opened = await subtle.decrypt({ name: 'AES-GCM', iv }, key, sealed);
  return new TextDecoder().decode(opened) === marker;
}

async function checkLocalDb(
  deps: SelfTestDeps,
  marker: string,
): Promise<SelfTestReport['localDb']> {
  const value = { marker };
  await deps.db.put('kv', KEY, value);
  const raw = await deps.readRaw(KEY);
  const back = await deps.db.get<{ marker: string }>('kv', KEY);
  await deps.db.delete('kv', KEY);
  if (back?.marker !== marker) throw new Error('get no retorna el valor desat');

  // Els adjunts de la valoració pendents d'enviar (ADR-087): fitxers, també xifrats.
  if (!(await deps.db.putFile(KEY, new Blob([marker], { type: 'text/plain' })))) {
    throw new Error('putFile no desa el fitxer');
  }
  const rawFile = await deps.readRaw(KEY, 'attachments');
  const file = await deps.db.getFile(KEY);
  await deps.db.delete('attachments', KEY);
  if ((await file?.text()) !== marker) throw new Error('getFile no retorna el fitxer desat');

  if (raw === undefined) return 'memory';
  const fileRecord = (rawFile ?? {}) as { data?: unknown; sealed?: unknown };
  return sealedWithout(raw, marker) &&
    fileRecord.data === undefined &&
    sealedWithout(fileRecord.sealed, marker)
    ? 'encrypted'
    : 'plain';
}

/** És un registre xifrat (`enc: 1`) on no es veu el text. */
function sealedWithout(raw: unknown, marker: string): boolean {
  const record = (raw ?? {}) as { enc?: unknown; data?: unknown };
  const visible =
    JSON.stringify(raw ?? null).includes(marker) ||
    (record.data instanceof ArrayBuffer && new TextDecoder().decode(record.data).includes(marker));
  return record.enc === 1 && !visible;
}

async function waitForReady(deps: SelfTestDeps, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (deps.isReady()) return true;
    await sleep(250);
  }
  return deps.isReady();
}
