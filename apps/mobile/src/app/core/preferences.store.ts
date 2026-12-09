import { HttpClient } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { DEFAULT_USER_PREFERENCES, type UserPreferences } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from './api';
import { AuthStore } from './auth/auth.store';

/**
 * Preferències del pacient (RF-10, ADR-048): aparença del calendari i recordatoris. Es llegeixen en
 * iniciar la sessió (sense connexió, la còpia desada) i es desen al servidor perquè siguin les mateixes a
 * tots els dispositius.
 */
@Injectable({ providedIn: 'root' })
export class PreferencesStore {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);

  private readonly value = signal<UserPreferences | null>(null);
  readonly prefs = computed(() => this.value() ?? DEFAULT_USER_PREFERENCES);
  readonly loaded = computed(() => this.value() !== null);

  constructor() {
    effect(() => {
      const patient = this.auth.user()?.role === 'PATIENT';
      untracked(() => (patient ? void this.load() : this.value.set(null)));
    });
  }

  async load(): Promise<void> {
    try {
      this.value.set(
        await firstValueFrom(this.http.get<UserPreferences>(`${this.api}/me/preferences`)),
      );
    } catch {
      // Es fan servir les preferències per defecte.
    }
  }

  /** Es mostra el canvi de seguida; si no es pot desar, es desfà i es llança l'error. */
  async save(change: Partial<UserPreferences>): Promise<UserPreferences> {
    const previous = this.prefs();
    this.value.set({ ...previous, ...change });
    try {
      const saved = await firstValueFrom(
        this.http.put<UserPreferences>(`${this.api}/me/preferences`, change),
      );
      this.value.set(saved);
      return saved;
    } catch (error) {
      this.value.set(previous);
      throw error;
    }
  }
}
