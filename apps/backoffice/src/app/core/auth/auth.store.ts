import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import {
  isProfessionalRole,
  type Locale,
  type LoginResponse,
  type Role,
  type SessionResponse,
  type TotpEnableResponse,
  type TotpSetupResponse,
} from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../api';
import { apiErrorOf } from '../api-error';

/** El compte existeix i la contrasenya és bona, però no és d'un professional. */
export class NotProfessionalError extends Error {}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Sessió del backoffice (ADR-016, ADR-018). Només hi entren els professionals, sempre amb segon factor:
 * el login amb contrasenya retorna un `mfaToken` que es guarda aquí fins a completar el TOTP.
 */
@Injectable({ providedIn: 'root' })
export class AuthStore {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);

  private readonly session = signal<SessionResponse | null>(null);
  readonly status = signal<'unknown' | 'anonymous' | 'authenticated'>('unknown');
  /** Repte de segon factor pendent (entre la contrasenya i el codi). */
  readonly challenge = signal<{ mfaToken: string; enrollmentRequired: boolean } | null>(null);

  readonly user = computed(() => this.session()?.user ?? null);
  readonly accessToken = computed(() => this.session()?.accessToken ?? null);

  private refreshing: Promise<boolean> | null = null;
  private restoring: Promise<void> | null = null;

  hasRole(...roles: Role[]): boolean {
    const role = this.user()?.role;
    return role !== undefined && roles.includes(role);
  }

  restore(): Promise<void> {
    this.restoring ??= this.refresh().then(() => undefined);
    return this.restoring;
  }

  /** Primer pas: contrasenya. Retorna si cal donar d'alta el TOTP o només verificar-lo. */
  async login(email: string, password: string): Promise<{ enrollmentRequired: boolean }> {
    const res = await firstValueFrom(
      this.http.post<LoginResponse>(`${this.api}/auth/login`, { email, password }),
    );
    if (res.kind === 'session') {
      // Un pacient o un tutor: el backoffice no és per a ell. Es tanca la sessió que s'acaba d'obrir.
      this.session.set(res);
      await this.logout();
      throw new NotProfessionalError();
    }
    this.challenge.set({ mfaToken: res.mfaToken, enrollmentRequired: res.enrollmentRequired });
    return { enrollmentRequired: res.enrollmentRequired };
  }

  setupTotp(): Promise<TotpSetupResponse> {
    return firstValueFrom(
      this.http.post<TotpSetupResponse>(`${this.api}/auth/totp/setup`, {
        mfaToken: this.challenge()?.mfaToken,
      }),
    );
  }

  /** Activa el TOTP i obre la sessió. Retorna els codis de recuperació (només es veuen ara). */
  async enableTotp(code: string): Promise<string[]> {
    const res = await firstValueFrom(
      this.http.post<TotpEnableResponse>(`${this.api}/auth/totp/enable`, {
        mfaToken: this.challenge()?.mfaToken,
        code,
      }),
    );
    const { recoveryCodes, ...session } = res;
    this.setSession(session);
    return recoveryCodes;
  }

  async verifyTotp(input: { code?: string; recoveryCode?: string }): Promise<void> {
    const session = await firstValueFrom(
      this.http.post<SessionResponse>(`${this.api}/auth/totp/verify`, {
        mfaToken: this.challenge()?.mfaToken,
        ...input,
      }),
    );
    this.setSession(session);
  }

  private setSession(session: SessionResponse): void {
    if (!isProfessionalRole(session.user.role)) throw new NotProfessionalError();
    this.session.set(session);
    this.challenge.set(null);
    this.status.set('authenticated');
  }

  /** Renova l'access token amb la cookie (una sola renovació simultània; un reintent si una altra pestanya ha rotat). */
  refresh(): Promise<boolean> {
    this.refreshing ??= (async () => {
      try {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const session = await firstValueFrom(
              this.http.post<SessionResponse>(`${this.api}/auth/refresh`, {}),
            );
            this.setSession(session);
            return true;
          } catch (error) {
            // Només si una altra pestanya acaba de rotar la cookie (l'API ho indica amb `details.retry`).
            const retry = attempt === 0 && apiErrorOf(error)?.details?.['retry'] === true;
            if (!retry) throw error;
            await wait(300);
          }
        }
        return false;
      } catch {
        this.clear();
        return false;
      } finally {
        this.refreshing = null;
      }
    })();
    return this.refreshing;
  }

  async logout(): Promise<void> {
    try {
      await firstValueFrom(this.http.post(`${this.api}/auth/logout`, {}));
    } catch {
      // La sessió local es tanca igualment.
    }
    this.clear();
  }

  /** L'idioma del compte ja s'ha desat al servidor (ADR-059). */
  setLocale(locale: Locale): void {
    this.session.update((session) =>
      session ? { ...session, user: { ...session.user, locale } } : session,
    );
  }

  clear(): void {
    this.session.set(null);
    this.challenge.set(null);
    this.status.set('anonymous');
  }

  /** Pàgina d'entrada segons el rol: la safata de treball o, per als editors de contingut, el catàleg. */
  homeUrl(): string {
    return this.hasRole('PHYSIO', 'ADMIN') ? '/inici' : '/cataleg';
  }
}
