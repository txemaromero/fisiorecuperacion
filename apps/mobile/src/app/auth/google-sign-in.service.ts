import { HttpClient } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import type { Locale, PublicConfig } from '@e-rehab/shared';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { isNative } from '../core/native';

interface GoogleIdApi {
  initialize(options: { client_id: string; callback: (r: { credential: string }) => void }): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
}

declare global {
  interface Window {
    google?: { accounts: { id: GoogleIdApi } };
  }
}

const GIS_SRC = 'https://accounts.google.com/gsi/client';

/**
 * Google Identity Services (ADR-022). El script de Google es carrega NOMÉS quan l'usuari ho demana:
 * abans no es fa cap petició a Google (com amb les tipografies, ADR-012).
 */
@Injectable({ providedIn: 'root' })
export class GoogleSignInService {
  private readonly http = inject(HttpClient);
  private readonly api = inject(API_BASE_URL);
  private loading: Promise<void> | null = null;

  /** Client ID web (null si Google està desactivat al servidor o a l'app nativa). */
  readonly clientId = signal<string | null>(null);

  async loadConfig(): Promise<void> {
    // Google no permet iniciar la sessió des d'un WebView incrustat (ADR-071): a l'app nativa, el
    // botó no es mostra i s'entra amb el correu i la contrasenya.
    if (isNative()) {
      this.clientId.set(null);
      return;
    }
    try {
      const config = await firstValueFrom(this.http.get<PublicConfig>(`${this.api}/config`));
      this.clientId.set(config.googleClientId);
    } catch {
      this.clientId.set(null);
    }
  }

  private loadScript(): Promise<void> {
    this.loading ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = GIS_SRC;
      script.async = true;
      script.onload = () => resolve();
      script.onerror = () => {
        this.loading = null;
        reject(new Error('No s’ha pogut carregar Google'));
      };
      document.head.appendChild(script);
    });
    return this.loading;
  }

  /**
   * Mostra el botó oficial de Google a `container` amb els textos en `locale`; `onCredential` rep
   * l'ID token.
   */
  async render(
    container: HTMLElement,
    onCredential: (idToken: string) => void,
    locale: Locale,
  ): Promise<void> {
    const clientId = this.clientId();
    if (!clientId) throw new Error('Google desactivat');
    await this.loadScript();
    const gis = window.google?.accounts.id;
    if (!gis) throw new Error('Google no disponible');
    gis.initialize({
      client_id: clientId,
      callback: (response) => onCredential(response.credential),
    });
    this.renderButton(container, locale);
  }

  /** Torna a dibuixar el botó ja inicialitzat (p. ex., en canviar l'idioma de la app). */
  renderButton(container: HTMLElement, locale: Locale): void {
    const gis = window.google?.accounts.id;
    if (!gis) return;
    container.replaceChildren();
    gis.renderButton(container, {
      theme: 'outline',
      size: 'large',
      text: 'continue_with',
      locale,
    });
  }
}
