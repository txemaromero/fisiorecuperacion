import { type Routes } from '@angular/router';
import { authGuard, consentGuard } from '../core/auth/auth.guards';
import { TabsPage } from './tabs.page';

export const TABS_ROUTES: Routes = [
  {
    path: '',
    component: TabsPage,
    children: [
      {
        path: 'inici',
        loadComponent: () => import('../home/home.page').then((m) => m.HomePage),
      },
      {
        path: 'exercicis',
        loadChildren: () => import('../catalog/catalog.routes').then((m) => m.CATALOG_ROUTES),
      },
      {
        path: 'xat',
        canActivate: [authGuard, consentGuard],
        loadComponent: () => import('../chat/chat.page').then((m) => m.ChatPage),
      },
      {
        path: 'tele-fisio',
        canActivate: [authGuard, consentGuard],
        loadComponent: () => import('../tele/tele.page').then((m) => m.TelePage),
      },
      {
        path: 'calendari',
        canActivate: [authGuard, consentGuard],
        loadComponent: () => import('../plan/calendar.page').then((m) => m.CalendarPage),
      },
      {
        path: 'configuracio',
        loadComponent: () => import('../settings/settings.page').then((m) => m.SettingsPage),
      },
      { path: '', redirectTo: 'inici', pathMatch: 'full' as const },
    ],
  },
];
