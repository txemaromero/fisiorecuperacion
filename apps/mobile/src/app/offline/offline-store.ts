import { inject, Injectable, signal } from '@angular/core';
import type { OfflineBundle } from '@e-rehab/shared';
import { todayLocal } from '../ui/calendar/calendar-dates';
import { LocalDb, type StoredResponse } from './local-db';
import { offlineResponse, type OfflineRoute } from './offline-resolvers';

/**
 * Respostes desades i paquet sense connexió (ADR-045). L'interceptor hi desa cada resposta de les rutes
 * del pacient i, sense connexió, en treu la més recent.
 */
@Injectable({ providedIn: 'root' })
export class OfflineStore {
  private readonly db = inject(LocalDb);
  private readonly current = signal<OfflineBundle | null>(null);
  /** L'últim paquet rebut (planes, sessions i exercicis). */
  readonly bundle = this.current.asReadonly();
  private loaded: Promise<void>;

  constructor() {
    this.loaded = this.load();
    this.db.onReset(() => this.current.set(null));
  }

  private async load(): Promise<void> {
    const bundle = await this.db.get<OfflineBundle>('kv', 'bundle');
    if (bundle && !this.current()) this.current.set(bundle);
  }

  async save(route: OfflineRoute, path: string, body: unknown): Promise<void> {
    if (route.kind === 'bundle') {
      this.current.set(body as OfflineBundle);
      await this.db.put('kv', 'bundle', body);
      return;
    }
    const entry: StoredResponse = { url: path, body, storedAt: new Date().toISOString() };
    await this.db.put('responses', path, entry);
  }

  /** La resposta sense connexió, o `undefined` si no n'hi ha cap. */
  async respond(route: OfflineRoute, path: string): Promise<unknown> {
    await this.loaded;
    const stored =
      route.kind === 'bundle' ? undefined : await this.db.get<StoredResponse>('responses', path);
    return offlineResponse(route, stored, this.current() ?? undefined, todayLocal());
  }
}
