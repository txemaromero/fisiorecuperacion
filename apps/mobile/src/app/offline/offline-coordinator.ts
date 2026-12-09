import { HttpClient } from '@angular/common/http';
import { computed, effect, inject, Injectable, untracked } from '@angular/core';
import type { OfflineBundle } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { AuthStore } from '../core/auth/auth.store';
import { PlanApi } from '../plan/plan.api';
import { NetworkStatus } from './network-status';
import { OfflineMedia } from './offline-media';
import { SyncQueue } from './sync-queue';

/** Com a màxim, un paquet nou cada 2 minuts si no hi ha hagut canvis. */
const REFRESH_EVERY_MS = 2 * 60_000;

/**
 * Manté al dia les dades sense connexió del pacient (ADR-045, ADR-047): demana el paquet en iniciar la
 * sessió, en recuperar la connexió, en tornar a la app i després de cada canvi del pla; i, si el pacient
 * ho ha acceptat, desa els vídeos nous (no amb dades mòbils, si el dispositiu ho sap).
 */
@Injectable({ providedIn: 'root' })
export class OfflineCoordinator {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);
  private readonly network = inject(NetworkStatus);
  private readonly plans = inject(PlanApi);
  private readonly queue = inject(SyncQueue);
  private readonly media = inject(OfflineMedia);

  private readonly patient = computed(() => this.auth.user()?.role === 'PATIENT');
  private lastRefresh = 0;
  private refreshing: Promise<boolean> | null = null;

  constructor() {
    effect(() => {
      if (this.patient() && this.network.online()) untracked(() => void this.refresh());
    });
    // Després de cada canvi (sessió, valoració, sincronització): el paquet torna a estar al dia.
    effect(() => {
      this.plans.changes();
      untracked(() => void this.refresh(true));
    });
    effect(() => {
      const missing = this.media.summary().missing;
      const auto =
        this.media.enabled() &&
        missing > 0 &&
        this.network.online() &&
        this.network.connectionType() !== 'cellular' &&
        !this.media.progress() &&
        this.queue.count() === 0;
      if (auto) untracked(() => void this.media.download());
    });
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.refresh();
      });
    }
  }

  /** Demana el paquet (l'interceptor el desa). Fals si no s'ha pogut. */
  refresh(force = false): Promise<boolean> {
    if (!this.patient() || !this.network.online()) return Promise.resolve(false);
    if (!force && Date.now() - this.lastRefresh < REFRESH_EVERY_MS) return Promise.resolve(true);
    // Si n'hi ha un en curs i hi ha hagut un canvi, se'n demana un altre en acabar.
    if (force && this.refreshing) return this.refreshing.then(() => this.refresh(true));
    this.refreshing ??= firstValueFrom(this.http.get<OfflineBundle>(`${this.api}/me/offline`))
      .then(() => {
        this.lastRefresh = Date.now();
        return true;
      })
      .catch(() => false)
      .finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /** «Descarregar els vídeos»: amb URLs vigents (es renova el paquet) i el consentiment del pacient. */
  async downloadMedia(): Promise<boolean> {
    await this.refresh(true);
    return this.media.download();
  }
}
