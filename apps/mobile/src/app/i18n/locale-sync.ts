import { HttpClient } from '@angular/common/http';
import { effect, inject, Injectable, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { AuthStore } from '../core/auth/auth.store';
import { I18n } from './i18n.service';

/**
 * L'idioma de la app i el del compte coincideixen (ADR-051, ADR-052): si la persona no n'ha triat cap en
 * aquest dispositiu, la app agafa el del compte; si n'ha triat un, es desa al compte (correus, avisos i
 * textos legals en el mateix idioma).
 */
@Injectable({ providedIn: 'root' })
export class LocaleSync {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly auth = inject(AuthStore);
  private readonly i18n = inject(I18n);
  private synced: string | null = null;

  constructor() {
    effect(() => {
      const lang = this.i18n.lang();
      const user = this.auth.user();
      if (!user || this.auth.offline()) return;
      untracked(() => {
        if (!this.i18n.hasChoice()) {
          if (user.locale !== lang) this.i18n.use(user.locale, false);
          return;
        }
        const key = `${user.id}:${lang}`;
        if (user.locale === lang || this.synced === key) return;
        this.synced = key;
        void firstValueFrom(this.http.patch(`${this.api}/me`, { locale: lang }))
          .then(() => this.auth.loadMe())
          .catch(() => (this.synced = null));
      });
    });
  }
}
