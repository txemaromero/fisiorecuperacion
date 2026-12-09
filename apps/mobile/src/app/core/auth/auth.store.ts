import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import type {
  AuthUser,
  LoginResponse,
  MeResponse,
  MfaChallengeResponse,
  SessionResponse,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { LocalDb } from '../../offline/local-db';
import { NetworkStatus } from '../../offline/network-status';
import { API_BASE_URL } from '../api';
import { apiErrorOf } from '../api-error';
import { purgeSavedFiles } from '../native';
import { NativeSession } from './native-session';

export type AuthStatus = 'unknown' | 'anonymous' | 'authenticated';

/** Perfil desat al dispositiu per poder obrir la app sense connexió (ADR-050). */
interface CachedSession {
  user: AuthUser;
  me: MeResponse | null;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const isNetworkError = (error: unknown) => error instanceof HttpErrorResponse && error.status === 0;
/** Sense xarxa o amb el servidor caigut, el refresh token pot continuar sent vàlid: no s'oblida. */
const keepsRefreshToken = (error: unknown) =>
  error instanceof HttpErrorResponse && (error.status === 0 || error.status >= 500);

/**
 * Estat de la sessió (ADR-016). L'access token només viu en memòria; el refresh token és en una
 * cookie httpOnly que el navegador envia sol a `/api/auth/*`. A l'app nativa (ADR-072) no hi ha cookie:
 * el refresh token arriba al cos de la resposta, es desa a l'emmagatzematge segur (`NativeSession`) i
 * s'envia al cos de `/auth/refresh` i `/auth/logout`.
 *
 * Sense connexió (ADR-050): si no es pot renovar la sessió per la xarxa però hi ha un perfil desat, la
 * app continua amb aquest perfil («sessió sense connexió», sense token). En tornar la xarxa es renova; si
 * la sessió ha caducat, es demana iniciar-la de nou sense perdre la cua.
 */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private readonly db = inject(LocalDb);
  private readonly network = inject(NetworkStatus);
  private readonly router = inject(Router);
  private readonly native = inject(NativeSession);

  private readonly session = signal<SessionResponse | null>(null);
  private readonly offlineUser = signal<AuthUser | null>(null);
  private readonly profile = signal<MeResponse | null>(null);
  readonly status = signal<AuthStatus>('unknown');

  readonly user = computed(() => this.session()?.user ?? this.offlineUser());
  readonly accessToken = computed(() => this.session()?.accessToken ?? null);
  readonly me = this.profile.asReadonly();
  readonly pendingConsents = computed(() => this.profile()?.pendingConsents ?? []);
  /** Sessió recuperada del dispositiu, sense connexió amb el servidor. */
  readonly offline = computed(() => this.session() === null && this.offlineUser() !== null);

  private refreshing: Promise<boolean> | null = null;
  private restoring: Promise<void> | null = null;
  private readonly logoutHooks = new Set<() => Promise<void> | void>();

  constructor() {
    // En recuperar la connexió amb una sessió sense connexió, es renova.
    effect(() => {
      if (this.network.online() && this.offline()) untracked(() => void this.reconnect());
    });
  }

  /** En arrencar l'app: si hi ha cookie de sessió, la recupera. Només es fa una vegada. */
  restore(): Promise<void> {
    this.restoring ??= this.refresh().then(() => undefined);
    return this.restoring;
  }

  async login(email: string, password: string): Promise<SessionResponse | MfaChallengeResponse> {
    const res = await firstValueFrom(
      this.http.post<LoginResponse>(`${this.api}/auth/login`, { email, password }),
    );
    if (res.kind === 'session') await this.setSession(res);
    return res;
  }

  async setSession(session: SessionResponse): Promise<void> {
    // El refresh token (només a l'app nativa) va a l'emmagatzematge segur, mai a la memòria.
    const { refreshToken, ...rest } = session;
    if (refreshToken && this.native.enabled) await this.native.store(refreshToken);
    await this.claimDevice(rest.user.id);
    this.session.set(rest);
    this.offlineUser.set(null);
    this.status.set('authenticated');
    await this.loadMe();
  }

  /** Torna a llegir `/me` (p. ex., després d'acceptar consentiments). */
  async loadMe(): Promise<void> {
    try {
      const me = await firstValueFrom(this.http.get<MeResponse>(`${this.api}/me`));
      this.profile.set(me);
      const user = this.user();
      if (user) await this.db.put('kv', 'session', { user, me } satisfies CachedSession);
    } catch {
      this.profile.set(null);
    }
  }

  /**
   * Renova l'access token amb la cookie. Si arriben diverses peticions alhora, totes esperen la
   * mateixa renovació. Si una altra pestanya acaba de rotar la cookie, es torna a provar una vegada.
   */
  refresh(): Promise<boolean> {
    this.refreshing ??= (async () => {
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          // A la web, la cookie; a l'app nativa, el token desat (si no n'hi ha, no hi ha sessió).
          const body = this.native.enabled ? await this.nativeBody() : {};
          if (!body) {
            this.reset();
            return false;
          }
          try {
            const session = await firstValueFrom(
              this.http.post<SessionResponse>(`${this.api}/auth/refresh`, body),
            );
            await this.setSession(session);
            return true;
          } catch (error) {
            // Només si una altra pestanya acaba de rotar la cookie (l'API ho indica amb `details.retry`).
            const retry = attempt === 0 && apiErrorOf(error)?.details?.['retry'] === true;
            if (!retry) throw error;
            await wait(300);
          }
        }
        return false;
      } catch (error) {
        if (isNetworkError(error) && (await this.resumeOffline())) return false;
        // El servidor ha rebutjat la sessió: fora també el refresh token del dispositiu.
        if (keepsRefreshToken(error)) this.reset();
        else await this.clear();
        return false;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  /** Sense xarxa: es continua amb el perfil desat, si n'hi ha. */
  private async resumeOffline(): Promise<boolean> {
    if (this.session()) return true;
    const cached = await this.db.get<CachedSession>('kv', 'session');
    if (!cached) return false;
    this.offlineUser.set(cached.user);
    this.profile.set(cached.me);
    this.status.set('authenticated');
    return true;
  }

  private async reconnect(): Promise<void> {
    if (await this.refresh()) return;
    if (this.status() === 'anonymous') {
      await this.router.navigate(['/login'], { queryParams: { redirect: this.router.url } });
    }
  }

  /** Un altre usuari al mateix dispositiu: fora les dades de l'anterior (ADR-045). */
  private async claimDevice(userId: string): Promise<void> {
    const owner = await this.db.get<string>('kv', 'owner');
    if (owner && owner !== userId) await this.db.clearAll();
    if (owner !== userId) await this.db.put('kv', 'owner', userId);
  }

  /** Feines abans de tancar la sessió (p. ex., donar de baixa el dispositiu de les notificacions). */
  onLogout(hook: () => Promise<void> | void): void {
    this.logoutHooks.add(hook);
  }

  async logout(): Promise<void> {
    for (const hook of this.logoutHooks) {
      try {
        await hook();
      } catch {
        // No impedeix tancar la sessió.
      }
    }
    try {
      const body = this.native.enabled ? ((await this.nativeBody()) ?? {}) : {};
      await firstValueFrom(this.http.post(`${this.api}/auth/logout`, body));
    } catch {
      // Encara que falli la crida, la sessió local es tanca igualment.
    }
    await this.clear();
    // Tancar la sessió esborra les dades del dispositiu (també la cua pendent, ADR-045) i, a l'app
    // nativa, la clau que les xifra i els fitxers compartits (ADR-076).
    await this.db.clearAll();
    await purgeSavedFiles();
  }

  /** Tanca la sessió local i, a l'app nativa, n'oblida el refresh token. */
  clear(): Promise<void> {
    this.reset();
    return this.native.remove();
  }

  /** Sense sessió, però sense tocar el refresh token desat (p. ex., sense xarxa). */
  private reset(): void {
    this.session.set(null);
    this.offlineUser.set(null);
    this.profile.set(null);
    this.status.set('anonymous');
  }

  /** Cos de `/auth/refresh` i `/auth/logout` a l'app nativa; null si no hi ha cap token desat. */
  private async nativeBody(): Promise<{ refreshToken: string } | null> {
    const refreshToken = await this.native.read();
    return refreshToken ? { refreshToken } : null;
  }
}
