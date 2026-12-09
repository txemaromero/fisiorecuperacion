import { Injectable } from '@angular/core';
import { type DBSchema, deleteDB, type IDBPDatabase, openDB } from 'idb';
import {
  forgetDeviceKey,
  loadDeviceKey,
  openBytes,
  openValue,
  type SealedRecord,
  sealBytes,
  sealValue,
} from './device-key';

/** Una resposta GET desada per a quan no hi ha connexió (ADR-045). */
export interface StoredResponse {
  url: string;
  body: unknown;
  storedAt: string;
}

/** Un fitxer (vídeo o miniatura) desat per fer servir sense connexió (ADR-047). */
export interface StoredMedia {
  assetId: string;
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  storedAt: string;
}

/**
 * Un fitxer desat (adjunts de la valoració pendents d'enviar, ADR-087): els bytes, xifrats a la app
 * nativa (`sealed`) o tal qual a la web (`data`), i el tipus.
 */
interface StoredFile {
  type: string;
  data?: ArrayBuffer;
  sealed?: SealedRecord;
}

/** Una entrada d'una cua sense connexió (operacions del pla o missatges del xat). */
export interface QueueEntry<T> {
  id: string;
  createdAt: string;
  value: T;
}

interface ErDb extends DBSchema {
  kv: { key: string; value: unknown };
  responses: { key: string; value: StoredResponse };
  outbox: { key: string; value: QueueEntry<unknown>; indexes: { byCreated: string } };
  chat: { key: string; value: QueueEntry<unknown>; indexes: { byCreated: string } };
  media: { key: string; value: StoredMedia };
  attachments: { key: string; value: StoredFile };
}

type StoreName = 'kv' | 'responses' | 'outbox' | 'chat' | 'media' | 'attachments';
const STORES: StoreName[] = ['kv', 'responses', 'outbox', 'chat', 'media', 'attachments'];
/** Vídeos i miniatures del catàleg: no són dades de salut i no es xifren (ADR-076). */
const PLAIN_STORES: ReadonlySet<StoreName> = new Set<StoreName>(['media']);
/** Nom de la base de dades (també el llegeix l'autodiagnòstic nadiu, ADR-080). */
export const DB_NAME = 'e-rehab';

/** On van les dades: a IndexedDB (`db`) o a la memòria (`null`), i amb quina clau (`null`: en clar). */
interface DbState {
  db: IDBPDatabase<ErDb> | null;
  key: CryptoKey | null;
}

/** El xifratge queda lligat al magatzem i a la clau del registre. */
const context = (store: StoreName, key: string) => `${store}/${key}`;

const byCreated = <T>(a: QueueEntry<T>, b: QueueEntry<T>) => a.createdAt.localeCompare(b.createdAt);

/**
 * Dades al dispositiu (ADR-045): IndexedDB amb `idb`. Tot és de l'usuari que ha iniciat la sessió i
 * s'esborra en tancar-la. Si el navegador no deixa fer servir IndexedDB (p. ex., en mode privat), les
 * dades es guarden en memòria: la app funciona igual, però no les conserva en tancar-la.
 *
 * A l'app nativa (ADR-076), els valors es xifren amb AES-256-GCM i la clau del dispositiu
 * (`device-key.ts`), llevat dels vídeos. Si no es pot xifrar, les dades van a la memòria, mai en clar al
 * disc. En tancar la sessió s'oblida la clau: el que pogués quedar al disc ja no es pot llegir.
 */
@Injectable({ providedIn: 'root' })
export class LocalDb {
  private db: Promise<IDBPDatabase<ErDb> | null> | null = null;
  private state: Promise<DbState> | null = null;
  /** L'esborrat en curs (`clearAll`): fins que no acaba, ningú no carrega la clau. */
  private clearing: Promise<void> = Promise.resolve();
  private readonly resetListeners = new Set<() => void>();
  private readonly memory = new Map<StoreName, Map<string, unknown>>(
    STORES.map((name) => [name, new Map()]),
  );

  private open(): Promise<IDBPDatabase<ErDb> | null> {
    this.db ??= (async () => {
      try {
        if (typeof indexedDB === 'undefined') return null;
        return await openDB<ErDb>(DB_NAME, 2, {
          upgrade(db, oldVersion) {
            if (oldVersion < 1) {
              db.createObjectStore('kv');
              db.createObjectStore('responses');
              db.createObjectStore('media');
              db.createObjectStore('outbox').createIndex('byCreated', 'createdAt');
              db.createObjectStore('chat').createIndex('byCreated', 'createdAt');
            }
            // v2: adjunts de la valoració pendents d'enviar (ADR-087).
            if (oldVersion < 2) db.createObjectStore('attachments');
          },
        });
      } catch {
        return null;
      }
    })();
    return this.db;
  }

  /** La base de dades i la clau, la primera vegada que calen. */
  private ready(): Promise<DbState> {
    this.state ??= (async (): Promise<DbState> => {
      await this.clearing;
      const db = await this.open();
      if (!db) return { db: null, key: null };
      const device = await loadDeviceKey();
      if (device.mode === 'plain') return { db, key: null };
      if (device.mode === 'memory') return { db: null, key: null };
      // Clau nova: el que hi hagués (d'una altra clau o d'abans del xifratge) ja no es pot llegir.
      if (device.fresh) await clearStores(db).catch(() => undefined);
      return { db, key: device.key };
    })();
    return this.state;
  }

  async get<T>(store: StoreName, key: string): Promise<T | undefined> {
    const { db, key: secret } = await this.ready();
    if (!db) return this.memory.get(store)!.get(key) as T | undefined;
    try {
      const stored = await db.get(store, key);
      if (stored === undefined || !secret || PLAIN_STORES.has(store)) {
        return stored as T | undefined;
      }
      const value = await openValue<T>(secret, context(store, key), stored);
      // Un registre que no es pot desxifrar no servirà mai més: fora.
      if (value === undefined) await db.delete(store, key);
      return value;
    } catch {
      return undefined;
    }
  }

  async put(store: StoreName, key: string, value: unknown): Promise<void> {
    const { db, key: secret } = await this.ready();
    if (!db) {
      this.memory.get(store)!.set(key, value);
      return;
    }
    try {
      const stored =
        secret && !PLAIN_STORES.has(store)
          ? await sealValue(secret, context(store, key), value)
          : value;
      await db.put(store, stored as never, key);
    } catch {
      // Sense espai o sense permís: no es desa (la app continua funcionant amb la xarxa).
    }
  }

  /**
   * Desa un fitxer (adjunts de la valoració pendents d'enviar, ADR-087): a la app nativa, xifrat com la
   * resta (són dades de salut); si no es pot xifrar, només a la memòria. Fals si no s'ha pogut desar
   * (p. ex., sense espai): qui el desa ho ha de dir al pacient.
   */
  async putFile(key: string, file: Blob): Promise<boolean> {
    const { db, key: secret } = await this.ready();
    if (!db) {
      this.memory.get('attachments')!.set(key, file);
      return true;
    }
    try {
      const bytes = await file.arrayBuffer();
      const stored: StoredFile = secret
        ? { type: file.type, sealed: await sealBytes(secret, context('attachments', key), bytes) }
        : { type: file.type, data: bytes };
      await db.put('attachments', stored, key);
      return true;
    } catch {
      return false;
    }
  }

  /** El fitxer desat, o `undefined` si no hi és o no es pot desxifrar (llavors s'esborra). */
  async getFile(key: string): Promise<Blob | undefined> {
    const { db, key: secret } = await this.ready();
    if (!db) return this.memory.get('attachments')!.get(key) as Blob | undefined;
    try {
      const stored = await db.get('attachments', key);
      if (!stored) return undefined;
      if (stored.data) return new Blob([stored.data], { type: stored.type });
      const bytes = secret
        ? await openBytes(secret, context('attachments', key), stored.sealed)
        : undefined;
      if (!bytes) {
        await db.delete('attachments', key);
        return undefined;
      }
      return new Blob([bytes], { type: stored.type });
    } catch {
      return undefined;
    }
  }

  async delete(store: StoreName, key: string): Promise<void> {
    const { db } = await this.ready();
    if (!db) {
      this.memory.get(store)!.delete(key);
      return;
    }
    try {
      await db.delete(store, key);
    } catch {
      // Res a fer.
    }
  }

  async keys(store: StoreName): Promise<string[]> {
    const { db } = await this.ready();
    if (!db) return [...this.memory.get(store)!.keys()];
    try {
      return (await db.getAllKeys(store)).map(String);
    } catch {
      return [];
    }
  }

  /** Les entrades d'una cua, de la més antiga a la més recent. */
  async queue<T>(store: 'outbox' | 'chat'): Promise<QueueEntry<T>[]> {
    const { db, key: secret } = await this.ready();
    if (!db) {
      return ([...this.memory.get(store)!.values()] as QueueEntry<T>[]).sort(byCreated);
    }
    try {
      if (!secret) return (await db.getAllFromIndex(store, 'byCreated')) as QueueEntry<T>[];
      // Xifrades, l'índex no veu `createdAt`: es llegeixen totes i s'ordenen aquí.
      const tx = db.transaction(store);
      const [keys, records] = await Promise.all([
        tx.store.getAllKeys(),
        tx.store.getAll(),
        tx.done,
      ]);
      const entries: QueueEntry<T>[] = [];
      for (const [index, record] of records.entries()) {
        const id = String(keys[index]);
        const entry = await openValue<QueueEntry<T>>(secret, context(store, id), record);
        if (entry) entries.push(entry);
        else await db.delete(store, id).catch(() => undefined);
      }
      return entries.sort(byCreated);
    } catch {
      return [];
    }
  }

  async clear(store: StoreName): Promise<void> {
    const { db } = await this.ready();
    if (!db) {
      this.memory.get(store)!.clear();
      return;
    }
    try {
      await db.clear(store);
    } catch {
      // Res a fer.
    }
  }

  /** Els serveis amb dades en memòria (cua, paquet, fitxers) s'hi subscriuen per buidar-les. */
  onReset(listener: () => void): void {
    this.resetListeners.add(listener);
  }

  /** En tancar la sessió (o si entra un altre usuari): fora totes les dades del dispositiu. */
  async clearAll(): Promise<void> {
    for (const map of this.memory.values()) map.clear();
    for (const listener of this.resetListeners) listener();
    const previous = this.state;
    this.state = null;
    this.clearing = (async () => {
      await previous;
      // Primer la clau (ADR-076): encara que l'esborrat de sota falli, el que quedi ja no es pot llegir.
      await forgetDeviceKey();
      // També en mode memòria: hi pot haver dades d'un altre arrencament de la mateixa persona.
      const db = await this.open();
      if (!db) return;
      try {
        await clearStores(db);
      } catch {
        db.close();
        this.db = null;
        await deleteDB(DB_NAME).catch(() => undefined);
      }
    })();
    await this.clearing;
  }
}

async function clearStores(db: IDBPDatabase<ErDb>): Promise<void> {
  const tx = db.transaction(STORES, 'readwrite');
  await Promise.all([...STORES.map((name) => tx.objectStore(name).clear()), tx.done]);
}
