import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@e-rehab/shared';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { I18n } from '../../i18n/i18n.service';
import { API_BASE_URL } from '../api';
import { isNative } from '../native';
import { AuthStore } from './auth.store';
import { NATIVE_CLIENT_HEADER, NATIVE_CLIENT_VALUE } from './native-session';

/**
 * A les peticions a l'API: afegeix la capçalera anti-CSRF i l'access token. Si una petició protegida
 * respon 401, renova la sessió (una sola renovació per a totes) i la repeteix una vegada. A l'app nativa
 * hi afegeix `X-Client: native`: l'API dona i llegeix el refresh token al cos, no en una cookie (ADR-072).
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(API_BASE_URL);
  if (!req.url.startsWith(`${api}/`)) return next(req);

  const store = inject(AuthStore);
  const i18n = inject(I18n);
  const isAuthEndpoint = req.url.startsWith(`${api}/auth/`);
  const native = isNative();
  const withAuth = (token: string | null) =>
    req.clone({
      withCredentials: true,
      setHeaders: {
        [CSRF_HEADER]: CSRF_HEADER_VALUE,
        // Contingut, textos legals, horaris i errors en l'idioma de la app (ADR-052, ADR-089).
        'Accept-Language': i18n.lang(),
        ...(native && { [NATIVE_CLIENT_HEADER]: NATIVE_CLIENT_VALUE }),
        ...(token && !isAuthEndpoint && { Authorization: `Bearer ${token}` }),
      },
    });

  const token = store.accessToken();
  return next(withAuth(token)).pipe(
    catchError((error: unknown) => {
      if (
        !(error instanceof HttpErrorResponse) ||
        error.status !== 401 ||
        isAuthEndpoint ||
        !token
      ) {
        return throwError(() => error);
      }
      return from(store.refresh()).pipe(
        switchMap((ok) => (ok ? next(withAuth(store.accessToken())) : throwError(() => error))),
      );
    }),
  );
};
