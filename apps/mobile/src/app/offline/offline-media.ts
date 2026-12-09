import { computed, inject, Injectable, signal } from '@angular/core';
import { type CatalogMedia, INTL_LOCALE, type Locale, type OfflineBundle } from '@e-rehab/shared';
import { activeLocale, I18n } from '../i18n/i18n.service';
import { LocalDb, type StoredMedia } from './local-db';
import { OfflineStore } from './offline-store';

/** Fitxer propi d'un exercici (vídeo, miniatura o subtítols) que es pot desar al dispositiu. */
export type DownloadableMedia = CatalogMedia & { assetId: string };

const CONSENT_KEY = 'media-consent';
const VTT = 'text/vtt';

/** Els fitxers propis dels exercicis del paquet, sense repetir. */
export function bundleMedia(bundle: OfflineBundle | null): DownloadableMedia[] {
  const found = new Map<string, DownloadableMedia>();
  for (const phase of bundle?.phases ?? []) {
    for (const exercise of phase.exercises) {
      // `?? []`: un paquet desat abans de la Fase 13 encara no porta subtítols.
      for (const media of [exercise.video, exercise.thumbnail, ...(exercise.subtitles ?? [])]) {
        if (media?.assetId && !found.has(media.assetId)) {
          found.set(media.assetId, media as DownloadableMedia);
        }
      }
    }
  }
  return [...found.values()];
}

/** «1,2 MB», «850 kB». */
export function formatBytes(bytes: number, locale: Locale = activeLocale()): string {
  const format = (value: number, unit: string) =>
    `${value.toLocaleString(INTL_LOCALE[locale], { maximumFractionDigits: 1 })} ${unit}`;
  if (bytes >= 1_000_000) return format(bytes / 1_000_000, 'MB');
  return format(Math.max(1, Math.round(bytes / 1000)), 'kB');
}

/**
 * Vídeos del pla sense connexió (ADR-047): només si el pacient ho accepta, comprovant l'espai, i desats
 * a IndexedDB per id del fitxer (les URLs signades caduquen). El reproductor fa servir la còpia local.
 */
@Injectable({ providedIn: 'root' })
export class OfflineMedia {
  private readonly db = inject(LocalDb);
  private readonly offline = inject(OfflineStore);
  private readonly i18n = inject(I18n);

  private readonly stored = signal<ReadonlySet<string>>(new Set());
  private readonly consent = signal(false);
  private readonly objectUrls = new Map<string, string>();
  /** Subtítols baixats amb connexió i no desats (per assetId o URL): blob en memòria. */
  private readonly fetchedTracks = new Map<string, Promise<string | null>>();

  /** Ids dels fitxers desats al dispositiu. */
  readonly downloaded = this.stored.asReadonly();
  /** El pacient ha demanat tenir els vídeos sense connexió (es mantenen al dia sols). */
  readonly enabled = this.consent.asReadonly();
  readonly progress = signal<{ done: number; total: number } | null>(null);
  /** Clau del text de l'error (el missatge segueix l'idioma de la app). */
  private readonly errorKey = signal<string | null>(null);
  readonly error = computed(() => {
    const key = this.errorKey();
    return key ? this.i18n.t(key) : null;
  });

  /** Què hi ha al pla i què falta per desar. */
  readonly summary = computed(() => {
    const all = bundleMedia(this.offline.bundle());
    const missing = all.filter((m) => !this.stored().has(m.assetId));
    const bytes = (list: DownloadableMedia[]) => list.reduce((s, m) => s + (m.sizeBytes ?? 0), 0);
    return {
      total: all.length,
      videos: all.filter((m) => m.mimeType.startsWith('video/')).length,
      bytes: bytes(all),
      missing: missing.length,
      missingBytes: bytes(missing),
    };
  });

  private readonly ready: Promise<void>;

  constructor() {
    this.ready = this.load();
    this.db.onReset(() => {
      for (const url of this.objectUrls.values()) URL.revokeObjectURL(url);
      this.objectUrls.clear();
      this.forgetFetchedTracks();
      this.stored.set(new Set());
      this.consent.set(false);
      this.progress.set(null);
      this.errorKey.set(null);
    });
  }

  private async load(): Promise<void> {
    const [keys, consent] = await Promise.all([
      this.db.keys('media'),
      this.db.get<boolean>('kv', CONSENT_KEY),
    ]);
    this.stored.set(new Set(keys));
    this.consent.set(consent === true);
  }

  /** URL local (blob) del fitxer, si és al dispositiu. */
  async localUrl(media: CatalogMedia | null | undefined): Promise<string | null> {
    await this.ready;
    const id = media?.assetId;
    if (!id || !this.stored().has(id)) return null;
    const known = this.objectUrls.get(id);
    if (known) return known;
    const entry = await this.db.get<StoredMedia>('media', id);
    if (!entry) return null;
    const url = URL.createObjectURL(entry.blob);
    this.objectUrls.set(id, url);
    return url;
  }

  /**
   * URL `blob:` d'uns subtítols (ADR-083): la còpia del dispositiu o, amb connexió, el fitxer baixat
   * (és petit). Així el `<track>` és del mateix origen i el `<video>` no necessita `crossorigin`, que
   * trencaria els vídeos externs sense CORS. Null si no es pot obtenir.
   */
  async textTrackUrl(media: CatalogMedia): Promise<string | null> {
    const local = await this.localUrl(media);
    if (local) return local;
    const key = media.assetId ?? media.url;
    let pending = this.fetchedTracks.get(key);
    if (!pending) {
      pending = fetch(media.url)
        .then(async (response) => {
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          return URL.createObjectURL(new Blob([await response.arrayBuffer()], { type: VTT }));
        })
        .catch(() => {
          this.fetchedTracks.delete(key);
          return null;
        });
      this.fetchedTracks.set(key, pending);
    }
    return pending;
  }

  private forgetFetchedTracks(): void {
    for (const pending of this.fetchedTracks.values()) {
      void pending.then((url) => url && URL.revokeObjectURL(url));
    }
    this.fetchedTracks.clear();
  }

  /**
   * Desa els fitxers que falten (amb el consentiment del pacient). Retorna cert si al final hi són tots.
   * Les URLs han de ser vigents: qui la crida renova abans el paquet si cal.
   */
  async download(): Promise<boolean> {
    await this.ready;
    if (this.progress()) return false;
    this.errorKey.set(null);
    this.consent.set(true);
    await this.db.put('kv', CONSENT_KEY, true);
    const missing = bundleMedia(this.offline.bundle()).filter((m) => !this.stored().has(m.assetId));
    const needed = missing.reduce((s, m) => s + (m.sizeBytes ?? 0), 0);
    if (!(await this.hasRoom(needed))) {
      this.errorKey.set('offline.media.noRoom');
      return false;
    }
    // Que el navegador no els esborri per falta d'espai (si ho permet).
    await navigator.storage?.persist?.().catch(() => false);
    this.progress.set({ done: 0, total: missing.length });
    try {
      for (const media of missing) {
        const response = await fetch(media.url);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        // Els subtítols, amb el tipus `text/vtt` exacte, sigui quin sigui el Content-Type del servidor.
        const blob =
          media.mimeType === VTT
            ? new Blob([await response.arrayBuffer()], { type: VTT })
            : await response.blob();
        await this.db.put('media', media.assetId, {
          assetId: media.assetId,
          blob,
          mimeType: media.mimeType,
          sizeBytes: blob.size,
          storedAt: new Date().toISOString(),
        } satisfies StoredMedia);
        this.stored.update((set) => new Set([...set, media.assetId]));
        this.progress.update((p) => (p ? { ...p, done: p.done + 1 } : p));
      }
      await this.prune();
      return true;
    } catch {
      this.errorKey.set('offline.media.failed');
      return false;
    } finally {
      this.progress.set(null);
    }
  }

  /** Esborra els vídeos desats (el pacient ja no els vol sense connexió). */
  async remove(): Promise<void> {
    await this.ready;
    for (const id of this.stored()) await this.db.delete('media', id);
    for (const url of this.objectUrls.values()) URL.revokeObjectURL(url);
    this.objectUrls.clear();
    this.stored.set(new Set());
    this.consent.set(false);
    this.errorKey.set(null);
    await this.db.delete('kv', CONSENT_KEY);
  }

  /** Fora els fitxers que ja no són al pla. */
  private async prune(): Promise<void> {
    const wanted = new Set(bundleMedia(this.offline.bundle()).map((m) => m.assetId));
    for (const id of this.stored()) {
      if (wanted.has(id)) continue;
      await this.db.delete('media', id);
      const url = this.objectUrls.get(id);
      if (url) URL.revokeObjectURL(url);
      this.objectUrls.delete(id);
      this.stored.update((set) => new Set([...set].filter((x) => x !== id)));
    }
  }

  private async hasRoom(bytes: number): Promise<boolean> {
    try {
      const estimate = await navigator.storage?.estimate?.();
      if (!estimate?.quota || estimate.usage === undefined) return true;
      return estimate.quota - estimate.usage > bytes * 1.1;
    } catch {
      return true;
    }
  }
}
