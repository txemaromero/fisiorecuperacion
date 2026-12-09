import { Capacitor } from '@capacitor/core';
import { LocalDb } from '../offline/local-db';
import { READY_MARK } from '../ui/splash.component';
import { reportNativeSelfTest, runNativeSelfTest, SELFTEST_PREFIX } from './native-selftest';
import { nativeSelfTestDeps } from './native-selftest-deps';

const deps = () => nativeSelfTestDeps(new LocalDb());

/** Plataforma dels tests: `Capacitor.isNativePlatform` la llegeix d'aquí. */
const native = { value: true };
const plugins = vi.hoisted(() => {
  const secureItems = new Map<string, unknown>();
  const files = new Set<string>();
  return {
    secureItems,
    files,
    secure: {
      get: vi.fn(async (key: string) => secureItems.get(key) ?? null),
      set: vi.fn(async (key: string, value: unknown) => void secureItems.set(key, value)),
      remove: vi.fn(async (key: string) => secureItems.delete(key)),
    },
    filesystem: {
      writeFile: vi.fn(async (options: { path: string }) => {
        files.add(options.path);
        return { uri: `file:///cache/${options.path}` };
      }),
      rmdir: vi.fn(async (options: { path: string }) => {
        for (const path of [...files]) if (path.startsWith(`${options.path}/`)) files.delete(path);
      }),
      stat: vi.fn(async (options: { path: string }) => {
        if (!files.has(options.path)) throw new Error('File does not exist');
        return { type: 'file', size: 1 };
      }),
    },
  };
});

vi.mock('@aparajita/capacitor-secure-storage', () => ({
  KeychainAccess: { whenUnlocked: 0, whenUnlockedThisDeviceOnly: 1 },
  SecureStorage: plugins.secure,
}));
vi.mock('@capacitor/filesystem', () => ({
  Directory: { Cache: 'CACHE' },
  Filesystem: plugins.filesystem,
}));

describe('native self-test (ADR-080)', () => {
  beforeEach(async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockImplementation(() => native.value);
    vi.spyOn(Capacitor, 'getPlatform').mockReturnValue('android');
    native.value = false;
    await new LocalDb().clearAll();
    native.value = true;
    plugins.secureItems.clear();
    plugins.files.clear();
    vi.clearAllMocks();
    performance.clearMarks(READY_MARK);
    performance.mark(READY_MARK);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('passes on a device that encrypts and keeps everything', async () => {
    const report = await runNativeSelfTest(deps());
    expect(report).toEqual({
      ok: true,
      platform: 'android',
      webCrypto: true,
      secureStorage: true,
      localDb: 'encrypted',
      files: true,
      ready: true,
      errors: [],
      timings: {
        webCrypto: expect.any(Number),
        secureStorage: expect.any(Number),
        localDb: expect.any(Number),
        files: expect.any(Number),
      },
    });
    // No deixa res al dispositiu.
    expect(plugins.secure.remove).toHaveBeenCalledWith('er.selftest', false);
    expect(plugins.files.size).toBe(0);
  });

  it('fails without WebCrypto, when the data would only be kept in memory', async () => {
    vi.stubGlobal('crypto', {});
    const report = await runNativeSelfTest(deps());
    expect(report).toMatchObject({ ok: false, webCrypto: false, localDb: 'memory' });
    expect(report.errors).toContain('webCrypto: crypto.subtle no hi és');
  });

  it('fails when the Keychain or Keystore refuses to keep the key', async () => {
    plugins.secure.set.mockRejectedValue(Object.assign(new Error('locked'), { code: 'osError' }));
    const report = await runNativeSelfTest(deps());
    expect(report).toMatchObject({ ok: false, secureStorage: false, localDb: 'memory' });
    expect(report.errors).toContain('secureStorage: locked');
  });

  it('fails when files cannot be written or are not purged', async () => {
    plugins.filesystem.writeFile.mockRejectedValueOnce(new Error('No space left'));
    expect(await runNativeSelfTest(deps())).toMatchObject({ ok: false, files: false });

    plugins.filesystem.rmdir.mockResolvedValueOnce(undefined);
    const report = await runNativeSelfTest(deps());
    expect(report.files).toBe(false);
    expect(report.errors).toContain('files: purgeSavedFiles no ha esborrat el fitxer');
  });

  it('fails if the first screen never gets painted', async () => {
    performance.clearMarks(READY_MARK);
    const report = await runNativeSelfTest(deps(), { readyTimeoutMs: 30 });
    expect(report).toMatchObject({ ok: false, ready: false });
  });

  it('writes the result in a single line that the CI can read', async () => {
    const lines: string[] = [];
    const report = await reportNativeSelfTest(deps(), (line) => lines.push(line));
    expect(lines).toHaveLength(1);
    expect(lines[0]!.startsWith(`${SELFTEST_PREFIX} `)).toBe(true);
    expect(JSON.parse(lines[0]!.slice(SELFTEST_PREFIX.length + 1))).toEqual(report);
  });
});
