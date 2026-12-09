import { type Routes } from '@angular/router';

/** Pestanya Exercicis (RF-04 a RF-07): pública, no exigeix sessió. */
export const CATALOG_ROUTES: Routes = [
  {
    path: '',
    loadComponent: () => import('./zones.page').then((m) => m.ZonesPage),
  },
  {
    path: 'zona/:slug',
    loadComponent: () => import('./treatments.page').then((m) => m.TreatmentsPage),
  },
  {
    path: 'tractament/:id',
    loadComponent: () => import('./session.page').then((m) => m.SessionPage),
  },
];
