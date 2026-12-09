import { isNative } from '../core/native';

/**
 * Xifratge de les dades sense connexió a l'app nativa (ADR-076). La clau és aleatòria i única de cada
 * dispositiu, es desa al Keychain (iOS, només aquest dispositiu i amb el dispositiu desbloquejat) o al
 * Keystore (Android), i a la memòria només hi és com a `CryptoKey` no exportable. A la web no hi ha clau:
 * hauria de viure al mateix origen que les dades i no les protegiria més.
 */

/** Clau de xifratge de `LocalDb` a l'emmagatzematge segur. */
export const LOCAL_DB_KEY = 'er.localdb.key';

/** Un valor xifrat tal com es desa a IndexedDB (AES-256-GCM, JSON a dins). */
export interface SealedRecord {
  enc: 1;
  iv: Uint8Array<ArrayBuffer>;
  data: ArrayBuffer;
}

/**
 * Com desa les dades `LocalDb`:
 * - `plain`: tal qual (web);
 * - `encrypted`: xifrades; `fresh` indica que la clau és nova i el que hi hagués ja no es pot llegir;
 * - `memory`: només a la memòria, perquè no es pot xifrar (mai no es desen dades de salut en clar).
 */
export type DeviceKeyState =
  { mode: 'plain' } | { mode: 'memory' } | { mode: 'encrypted'; key: CryptoKey; fresh: boolean };

const KEY_BYTES = 32;
const IV_BYTES = 12;
const ALGORITHM = 'AES-GCM';

/**
 * El plugin de l'emmagatzematge segur, carregat només quan cal. L'autodiagnòstic (ADR-080) el fa servir
 * per aquesta funció: un `import()` més des d'un fragment mandrós el portaria al paquet inicial.
 */
export const secureStorage = () => import('@aparajita/capacitor-secure-storage');
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/**
 * La clau del dispositiu. Si no n'hi ha (primer cop, o el Keychain/Keystore no s'ha restaurat amb la
 * còpia) o està malmesa, se'n crea una de nova. Si l'emmagatzematge segur falla o no hi ha WebCrypto,
 * `memory`: no s'esborra res, potser és passatger, i es torna a provar en el proper arrencament.
 */
export async function loadDeviceKey(): Promise<DeviceKeyState> {
  if (!isNative()) return { mode: 'plain' };
  if (!globalThis.crypto?.subtle) return { mode: 'memory' };
  try {
    const { KeychainAccess, SecureStorage } = await secureStorage();
    let stored: unknown = null;
    try {
      stored = await SecureStorage.get(LOCAL_DB_KEY, false, false);
    } catch (error) {
      // Dades malmeses: com si no n'hi hagués. Qualsevol altre error és del sistema.
      if (!isInvalidData(error)) throw error;
    }
    const raw = typeof stored === 'string' ? fromBase64(stored) : null;
    if (raw?.length === KEY_BYTES) {
      return { mode: 'encrypted', key: await importKey(raw), fresh: false };
    }
    const fresh = crypto.getRandomValues(new Uint8Array(KEY_BYTES));
    await SecureStorage.set(
      LOCAL_DB_KEY,
      toBase64(fresh),
      false,
      false,
      KeychainAccess.whenUnlockedThisDeviceOnly,
    );
    return { mode: 'encrypted', key: await importKey(fresh), fresh: true };
  } catch {
    return { mode: 'memory' };
  }
}

/**
 * Oblida la clau (en tancar la sessió): el que encara quedi al disc ja no es pot desxifrar. La propera
 * escriptura en crea una de nova. A la web no fa res i mai no falla.
 */
export async function forgetDeviceKey(): Promise<void> {
  if (!isNative()) return;
  try {
    const { SecureStorage } = await secureStorage();
    await SecureStorage.remove(LOCAL_DB_KEY, false);
  } catch {
    // Ja no hi era o no s'hi pot accedir: la propera vegada es tornarà a provar.
  }
}

/** Xifra `value` (JSON) lligat a `context` (magatzem i clau): no es pot moure a cap altre registre. */
export function sealValue(key: CryptoKey, context: string, value: unknown): Promise<SealedRecord> {
  return sealBytes(key, context, encoder.encode(JSON.stringify(value)));
}

/** El valor desxifrat, o `undefined` si el registre no és d'aquesta clau, s'ha alterat o no és xifrat. */
export async function openValue<T>(
  key: CryptoKey,
  context: string,
  record: unknown,
): Promise<T | undefined> {
  const plain = await openBytes(key, context, record);
  if (!plain) return undefined;
  try {
    return JSON.parse(decoder.decode(plain)) as T;
  } catch {
    return undefined;
  }
}

/**
 * Xifra uns bytes lligats a `context`: també els fitxers, com els adjunts de la valoració pendents
 * d'enviar (ADR-087), que són dades de salut.
 */
export async function sealBytes(
  key: CryptoKey,
  context: string,
  bytes: BufferSource,
): Promise<SealedRecord> {
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const data = await crypto.subtle.encrypt(
    { name: ALGORITHM, iv, additionalData: encoder.encode(context) },
    key,
    bytes,
  );
  return { enc: 1, iv, data };
}

/** Els bytes desxifrats, o `undefined` si el registre no és d'aquesta clau, s'ha alterat o no és xifrat. */
export async function openBytes(
  key: CryptoKey,
  context: string,
  record: unknown,
): Promise<ArrayBuffer | undefined> {
  if (!isSealed(record)) return undefined;
  try {
    return await crypto.subtle.decrypt(
      { name: ALGORITHM, iv: record.iv, additionalData: encoder.encode(context) },
      key,
      record.data,
    );
  } catch {
    return undefined;
  }
}

function isSealed(record: unknown): record is SealedRecord {
  if (typeof record !== 'object' || record === null) return false;
  const { enc, iv, data } = record as Partial<SealedRecord>;
  return (
    enc === 1 &&
    ArrayBuffer.isView(iv) &&
    iv.byteLength === IV_BYTES &&
    Object.prototype.toString.call(data) === '[object ArrayBuffer]'
  );
}

/** `StorageError` del plugin amb el codi `invalidData` (sense importar-ne la classe). */
function isInvalidData(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'invalidData';
}

async function importKey(raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey('raw', raw, ALGORITHM, false, ['encrypt', 'decrypt']);
  } finally {
    raw.fill(0);
  }
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> | null {
  try {
    return Uint8Array.from(atob(text), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}
