import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { Role } from '@e-rehab/shared';
import { AuthStore } from './auth.store';

/** Tot el backoffice requereix una sessió de professional (amb segon factor). */
export const professionalGuard: CanActivateFn = async (_route, state) => {
  const store = inject(AuthStore);
  const router = inject(Router);
  await store.restore();
  return store.status() === 'authenticated'
    ? true
    : router.createUrlTree(['/login'], { queryParams: { redirect: state.url } });
};

/** Restringeix una secció a uns rols (l'API ho torna a comprovar). */
export const roleGuard =
  (...roles: Role[]): CanActivateFn =>
  () => {
    const store = inject(AuthStore);
    return store.hasRole(...roles) ? true : inject(Router).createUrlTree([store.homeUrl()]);
  };

/** El pas del segon factor només té sentit just després de la contrasenya. */
export const challengeGuard: CanActivateFn = () =>
  inject(AuthStore).challenge() ? true : inject(Router).createUrlTree(['/login']);
