import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import { AuthStore } from './auth.store';

/** Rutes que requereixen sessió: sense sessió, a l'inici de sessió (i després de tornada). */
export const authGuard: CanActivateFn = async (_route, state) => {
  const store = inject(AuthStore);
  const router = inject(Router);
  await store.restore();
  return store.status() === 'authenticated'
    ? true
    : router.createUrlTree(['/login'], { queryParams: { redirect: state.url } });
};

/** Si s'ha publicat una versió nova d'un text legal obligatori, primer cal tornar-la a acceptar (RF-02). */
export const consentGuard: CanActivateFn = async (_route, state) => {
  const store = inject(AuthStore);
  const router = inject(Router);
  await store.restore();
  return store.pendingConsents().length === 0
    ? true
    : router.createUrlTree(['/consentiments'], { queryParams: { redirect: state.url } });
};

/** Només per a qui no ha iniciat sessió (login, registre). */
export const anonymousGuard: CanActivateFn = async () => {
  const store = inject(AuthStore);
  const router = inject(Router);
  await store.restore();
  return store.status() === 'authenticated' ? router.createUrlTree(['/perfil']) : true;
};
