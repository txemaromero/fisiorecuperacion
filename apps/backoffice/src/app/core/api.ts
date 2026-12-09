import { InjectionToken } from '@angular/core';

/**
 * Prefix de l'API. En desenvolupament el dev-server l'envia a http://localhost:3000 (proxy.conf.json)
 * i en Docker ho fa nginx; així el backoffice és del mateix origen que l'API i no depèn de CORS.
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => '/api',
});
