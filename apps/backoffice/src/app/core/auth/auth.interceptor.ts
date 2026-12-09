import { HttpErrorResponse, type HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { CSRF_HEADER, CSRF_HEADER_VALUE } from '@e-rehab/shared';
import { catchError, from, switchMap, throwError } from 'rxjs';
import { activeLocale } from '../../i18n/i18n.service';
import { API_BASE_URL } from '../api';
import { AuthStore } from './auth.store';

/**
 * A les peticions a l'API: afegeix la capçalera anti-CSRF, l'idioma i l'access token. Si una petició protegida
 * respon 401, renova la sessió (una sola renovació per a totes) i la repeteix una vegada.
 */
export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(API_BASE_URL);
  if (!req.url.startsWith(`${api}/`)) return next(req);

  const store = inject(AuthStore);
  const isAuthEndpoint = req.url.startsWith(`${api}/auth/`);
  const withAuth = (token: string | null) =>
    req.clone({
      withCredentials: true,
      setHeaders: {
        [CSRF_HEADER]: CSRF_HEADER_VALUE,
        'Accept-Language': activeLocale(),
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
