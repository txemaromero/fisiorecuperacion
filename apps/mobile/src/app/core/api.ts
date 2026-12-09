import { InjectionToken } from '@angular/core';
import { BUILD_API_URL } from './build-env';
import { isNative } from './native';

/** API local per defecte a l'app nativa si el build no n'ha rebut cap (`ER_API_URL`). */
const NATIVE_DEFAULT_API = 'http://localhost:3000';

/**
 * Prefix de l'API segons on s'executa l'app. A la web és `/api`: en desenvolupament el dev-server
 * l'envia a http://localhost:3000 (proxy.conf.json) i en Docker ho fa nginx; així l'app és del mateix
 * origen que l'API i no depèn de CORS. A l'app nativa no hi ha proxy: és la URL absoluta del build
 * (ADR-070), sense la barra final.
 */
export function apiBaseUrl(native: boolean, buildUrl: string | null): string {
  if (!native) return '/api';
  return (buildUrl ?? NATIVE_DEFAULT_API).replace(/\/+$/, '');
}

export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => apiBaseUrl(isNative(), BUILD_API_URL),
});
