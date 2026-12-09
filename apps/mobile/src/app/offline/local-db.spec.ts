import { Capacitor } from '@capacitor/core';
import { openDB } from 'idb';
import { LOCAL_DB_KEY, type SealedRecord } from './device-key';
import { LocalDb, type QueueEntry } from './local-db';

/** Plataforma dels tests: `Capacitor.isNativePlatform` la llegeix d'aquí. */
const native = { value: true };
const secure = vi.hoisted(() => {
  const items = new Map<string, unknown>();
  /** Com el `StorageError` del plugin: un `code` per tipus d'error. */
  class StorageError extends Error {
    constructor(
      message: string,
      readonly code: string,
    ) {
      super(message);
    }
  }
  return {
    items,
    StorageError,
    plugin: {
      get: vi.fn(async (key: string) => items.get(key) ?? null),
      set: vi.fn(async (key: string, value: unknown) => void items.set(key, value)),
      remove: vi.fn(async (key: string) => items.delete(key)),
    },
  };
});

vi.mock('@aparajita/capacitor-secure-storage', () => ({
  KeychainAccess: { whenUnlocked: 0, whenUnlockedThisDeviceOnly: 1 },
  SecureStorage: secure.plugin,
}));

/** Dades de salut de mostra: no poden aparèixer mai al disc a l'app nativa. */
const SECRET = 'Em fa mal el genoll dret';
const SESSION = { user: { id: 'u1', fullName: 'Anna Puig' }, me: { note: SECRET } };

const entry = (id: string, createdAt: string): QueueEntry<unknown> => ({
  id,
  createdAt,
  value: { kind: 'FEEDBACK', comment: SECRET },
});

/** El que hi ha de debò a IndexedDB, sense passar per `LocalDb`. */
async function raw(store: string, key: string): Promise<unknown> {
  const db = await openDB('e-rehab');
  try {
    return await db.get(store, key);
  } finally {
    db.close();
  }
}

async function rawPut(store: string, key: string, value: unknown): Promise<void> {
  const db = await openDB('e-rehab');
  try {
    await db.put(store, value, key);
  } finally {
    db.close();
  }
}

const textOf = (record: unknown) => new TextDecoder().decode((record as SealedRecord).data);

describe('LocalDb encryption on the device (ADR-076)', () => {
  beforeEach(async () => {
    vi.spyOn(Capacitor, 'isNativePlatform').mockImplementation(() => native.value);
    // Cada test comença amb el dispositiu buit i sense clau.
    native.value = false;
    await new LocalDb().clearAll();
    native.value = true;
    secure.items.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('keeps the values as they are on the web, without a key', async () => {
    native.value = false;
    const db = new LocalDb();
    await db.put('kv', 'session', SESSION);
    expect(await raw('kv', 'session')).toEqual(SESSION);
    expect(await db.get('kv', 'session')).toEqual(SESSION);
    await db.clearAll();
    expect(secure.plugin.get).not.toHaveBeenCalled();
    expect(secure.plugin.set).not.toHaveBeenCalled();
    expect(secure.plugin.remove).not.toHaveBeenCalled();
  });

  it('encrypts everything but the catalogue videos on native', async () => {
    const db = new LocalDb();
    await db.put('kv', 'session', SESSION);
    await db.put('responses', '/me/summary', { url: '/me/summary', body: SESSION, storedAt: 'x' });
    await db.put('outbox', 'op2', entry('op2', '2026-11-29T10:00:01.000Z#000001'));
    await db.put('outbox', 'op1', entry('op1', '2026-11-29T10:00:00.000Z#000000'));
    await db.put('chat', 'm1', entry('m1', '2026-11-29T10:00:00.000Z'));

    const records: [string, string][] = [
      ['kv', 'session'],
      ['responses', '/me/summary'],
      ['outbox', 'op1'],
      ['chat', 'm1'],
    ];
    for (const [store, key] of records) {
      const record = await raw(store, key);
      // Ni el text ni la data de la cua (`createdAt`) queden en clar.
      expect(Object.keys(record as object).sort()).toEqual(['data', 'enc', 'iv']);
      expect(textOf(record)).not.toContain('genoll');
      expect(textOf(record)).not.toContain('Anna');
    }

    expect(await db.get('kv', 'session')).toEqual(SESSION);
    expect(await db.queue('outbox')).toEqual([
      entry('op1', '2026-11-29T10:00:00.000Z#000000'),
      entry('op2', '2026-11-29T10:00:01.000Z#000001'),
    ]);
    expect(await db.keys('outbox')).toEqual(['op1', 'op2']);

    // La clau és aleatòria, de 32 bytes, i només d'aquest dispositiu.
    expect(secure.plugin.set).toHaveBeenCalledOnce();
    expect(secure.plugin.set).toHaveBeenCalledWith(
      LOCAL_DB_KEY,
      expect.any(String),
      false,
      false,
      1,
    );
    expect(atob(secure.items.get(LOCAL_DB_KEY) as string)).toHaveLength(32);

    // Els vídeos del catàleg no són dades de salut: es desen sense xifrar.
    const media = { assetId: 'a1', mimeType: 'video/mp4', sizeBytes: 5, storedAt: 'x' };
    await db.put('media', 'a1', media);
    expect(await raw('media', 'a1')).toEqual(media);
    expect(await db.get('media', 'a1')).toEqual(media);
  });

  it('keeps the pending attachments encrypted on native and as they are on the web (ADR-087)', async () => {
    const photo = new Blob([SECRET], { type: 'image/png' });
    const db = new LocalDb();
    expect(await db.putFile('f1', photo)).toBe(true);
    const record = (await raw('attachments', 'f1')) as {
      type: string;
      data?: ArrayBuffer;
      sealed?: SealedRecord;
    };
    expect(record.type).toBe('image/png');
    expect(record.data).toBeUndefined();
    expect(textOf(record.sealed)).not.toContain('genoll');
    const back = await db.getFile('f1');
    expect(back?.type).toBe('image/png');
    expect(await back?.text()).toBe(SECRET);

    // Lligat a la seva clau: copiat a una altra no es pot llegir, i s'esborra.
    await rawPut('attachments', 'f2', record);
    expect(await db.getFile('f2')).toBeUndefined();
    expect(await raw('attachments', 'f2')).toBeUndefined();
    // En tancar la sessió, fora.
    await db.clearAll();
    expect(await raw('attachments', 'f1')).toBeUndefined();

    // Sense poder xifrar, només a la memòria.
    secure.plugin.get.mockRejectedValueOnce(new secure.StorageError('locked', 'osError'));
    const locked = new LocalDb();
    expect(await locked.putFile('f3', photo)).toBe(true);
    expect(await (await locked.getFile('f3'))?.text()).toBe(SECRET);
    expect(await raw('attachments', 'f3')).toBeUndefined();

    // A la web, tal com és (ADR-076).
    native.value = false;
    const web = new LocalDb();
    expect(await web.putFile('f4', photo)).toBe(true);
    expect(textOf(await raw('attachments', 'f4'))).toBe(SECRET);
    expect(await (await web.getFile('f4'))?.text()).toBe(SECRET);
  });

  it('reads the data again on the next start, with the same key', async () => {
    await new LocalDb().put('kv', 'session', SESSION);
    await new LocalDb().put('outbox', 'op1', entry('op1', '2026-11-29T10:00:00.000Z'));
    const next = new LocalDb();
    expect(await next.get('kv', 'session')).toEqual(SESSION);
    expect(await next.queue('outbox')).toHaveLength(1);
    expect(secure.plugin.set).toHaveBeenCalledOnce();
  });

  it('starts empty with a new key when the old one is missing or damaged', async () => {
    await new LocalDb().put('kv', 'session', SESSION);
    const first = secure.items.get(LOCAL_DB_KEY);

    // P. ex., una còpia restaurada en un altre dispositiu: hi ha dades, però no la clau.
    secure.items.clear();
    const restored = new LocalDb();
    expect(await restored.get('kv', 'session')).toBeUndefined();
    expect(await raw('kv', 'session')).toBeUndefined();
    expect(secure.items.get(LOCAL_DB_KEY)).not.toBe(first);

    // Dades d'una versió anterior, en clar, i la clau malmesa.
    await rawPut('kv', 'session', SESSION);
    secure.plugin.get.mockRejectedValueOnce(new secure.StorageError('corrupted', 'invalidData'));
    const damaged = new LocalDb();
    expect(await damaged.get('kv', 'session')).toBeUndefined();
    expect(await raw('kv', 'session')).toBeUndefined();
    await damaged.put('kv', 'session', SESSION);
    expect(await new LocalDb().get('kv', 'session')).toEqual(SESSION);
  });

  it('only keeps the data in memory when it cannot encrypt, without deleting anything', async () => {
    await new LocalDb().put('kv', 'session', SESSION);

    // El Keychain/Keystore falla (p. ex., el dispositiu encara és bloquejat).
    secure.plugin.get.mockRejectedValueOnce(new secure.StorageError('locked', 'osError'));
    const locked = new LocalDb();
    expect(await locked.get('kv', 'session')).toBeUndefined();
    await locked.put('kv', 'draft', { text: SECRET });
    expect(await locked.get('kv', 'draft')).toEqual({ text: SECRET });
    expect(await raw('kv', 'draft')).toBeUndefined();
    expect(await raw('kv', 'session')).toBeDefined();
    expect(secure.items.has(LOCAL_DB_KEY)).toBe(true);

    // En el proper arrencament, tot torna a funcionar.
    expect(await new LocalDb().get('kv', 'session')).toEqual(SESSION);
  });

  it('does not write anything to disk if it cannot keep a new key or has no WebCrypto', async () => {
    secure.plugin.set.mockRejectedValueOnce(new secure.StorageError('no keystore', 'osError'));
    const noStorage = new LocalDb();
    await noStorage.put('kv', 'session', SESSION);
    expect(await noStorage.get('kv', 'session')).toEqual(SESSION);
    expect(await raw('kv', 'session')).toBeUndefined();

    secure.plugin.get.mockClear();
    vi.stubGlobal('crypto', {});
    const noCrypto = new LocalDb();
    await noCrypto.put('outbox', 'op1', entry('op1', '2026-11-29T10:00:00.000Z'));
    expect(await noCrypto.queue('outbox')).toHaveLength(1);
    expect(await raw('outbox', 'op1')).toBeUndefined();
    expect(secure.plugin.get).not.toHaveBeenCalled();
  });

  it('drops records that have been altered or moved to another key', async () => {
    const db = new LocalDb();
    await db.put('kv', 'session', SESSION);
    await db.put('kv', 'owner', 'u2');

    // El registre d'una altra clau, copiat a sobre: el xifratge hi està lligat.
    await rawPut('kv', 'session', await raw('kv', 'owner'));
    expect(await db.get('kv', 'session')).toBeUndefined();
    expect(await raw('kv', 'session')).toBeUndefined();

    // Un byte canviat.
    const owner = (await raw('kv', 'owner')) as SealedRecord;
    const bytes = new Uint8Array(owner.data);
    bytes[0] = bytes[0]! ^ 1;
    await rawPut('kv', 'owner', owner);
    expect(await db.get('kv', 'owner')).toBeUndefined();

    // A la cua, s'omet i s'esborra (i les altres entrades continuen).
    await db.put('outbox', 'op1', entry('op1', '2026-11-29T10:00:00.000Z'));
    await db.put('outbox', 'op2', entry('op2', '2026-11-29T10:00:01.000Z'));
    await rawPut('outbox', 'op2', entry('op2', '2026-11-29T10:00:01.000Z'));
    expect((await db.queue('outbox')).map((e) => e.id)).toEqual(['op1']);
    expect(await raw('outbox', 'op2')).toBeUndefined();
  });

  it('forgets the key when the session is closed, so leftovers cannot be read', async () => {
    const db = new LocalDb();
    await db.put('kv', 'session', SESSION);
    const key = secure.items.get(LOCAL_DB_KEY);
    // Una còpia del que podria quedar al disc després d'esborrar-ho.
    const leftover = await raw('kv', 'session');

    await db.clearAll();
    expect(secure.plugin.remove).toHaveBeenCalledWith(LOCAL_DB_KEY, false);
    expect(secure.items.has(LOCAL_DB_KEY)).toBe(false);
    expect(await raw('kv', 'session')).toBeUndefined();

    // La persona següent té una clau nova; el que quedava ja no es pot desxifrar.
    await db.put('kv', 'owner', 'u2');
    expect(secure.items.get(LOCAL_DB_KEY)).toEqual(expect.any(String));
    expect(secure.items.get(LOCAL_DB_KEY)).not.toBe(key);
    await rawPut('kv', 'session', leftover);
    expect(await db.get('kv', 'session')).toBeUndefined();
    expect(await db.get('kv', 'owner')).toBe('u2');
  });

  it('makes writes that arrive during the wipe wait for the new key', async () => {
    const db = new LocalDb();
    await db.put('kv', 'session', SESSION);
    await Promise.all([db.clearAll(), db.put('kv', 'owner', 'u2')]);
    expect(await raw('kv', 'session')).toBeUndefined();
    // En el proper arrencament es pot llegir: no s'ha xifrat amb la clau que s'acabava d'oblidar.
    expect(await new LocalDb().get('kv', 'owner')).toBe('u2');
  });
});
