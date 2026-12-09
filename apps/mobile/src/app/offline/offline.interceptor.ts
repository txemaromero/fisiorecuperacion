import {
  type HttpEvent,
  HttpErrorResponse,
  HttpHeaders,
  type HttpInterceptorFn,
  HttpResponse,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, from, map, type Observable, of, switchMap, tap, throwError } from 'rxjs';
import { API_BASE_URL } from '../core/api';
import { NetworkStatus } from './network-status';
import { offlineRoute, overlayPending } from './offline-resolvers';
import { OfflineStore } from './offline-store';
import { SyncQueue } from './sync-queue';

/** Capçalera de les respostes que surten de les dades del dispositiu (sense connexió). */
export const OFFLINE_RESPONSE_HEADER = 'X-Er-Offline';

const isNetworkError = (error: unknown): error is HttpErrorResponse =>
  error instanceof HttpErrorResponse && error.status === 0;

/**
 * Sense connexió (ADR-045): les rutes GET del pacient es demanen primer a la xarxa i cada resposta es
 * desa; si no hi ha xarxa, es responen amb el que hi ha al dispositiu. A totes s'hi apliquen els canvis
 * de la cua que el servidor encara no ha rebut. També informa `NetworkStatus` de cada èxit o error de xarxa.
 */
export const offlineInterceptor: HttpInterceptorFn = (req, next) => {
  const api = inject(API_BASE_URL);
  if (!req.url.startsWith(`${api}/`)) return next(req);
  const network = inject(NetworkStatus);
  const track = (events: Observable<HttpEvent<unknown>>) =>
    events.pipe(
      tap({
        next: (event) => {
          if (event instanceof HttpResponse) network.reportSuccess();
        },
        error: (error: unknown) => {
          if (isNetworkError(error)) network.reportFailure();
        },
      }),
    );

  const path = req.urlWithParams.slice(api.length);
  const route = req.method === 'GET' ? offlineRoute(path) : null;
  if (!route) return track(next(req));

  const store = inject(OfflineStore);
  const queue = inject(SyncQueue);
  const withPending = (response: HttpResponse<unknown>) =>
    response.clone({ body: overlayPending(route, response.body, queue.pending()) });
  const fromDevice = (error: HttpErrorResponse) =>
    from(store.respond(route, path)).pipe(
      switchMap((body) =>
        body === undefined
          ? throwError(() => error)
          : of(
              withPending(
                new HttpResponse({
                  status: 200,
                  body,
                  url: req.urlWithParams,
                  headers: new HttpHeaders({ [OFFLINE_RESPONSE_HEADER]: '1' }),
                }),
              ),
            ),
      ),
    );

  // El dispositiu diu que no té xarxa: ni s'intenta.
  if (!network.deviceOnline()) {
    return fromDevice(
      new HttpErrorResponse({ status: 0, statusText: 'Offline', url: req.urlWithParams }),
    );
  }
  return track(next(req)).pipe(
    map((event) => {
      if (!(event instanceof HttpResponse)) return event;
      void store.save(route, path, event.body);
      return withPending(event);
    }),
    catchError((error: unknown) =>
      isNetworkError(error) ? fromDevice(error) : throwError(() => error),
    ),
  );
};
