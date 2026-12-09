import { type Routes } from '@angular/router';
import { anonymousGuard, authGuard, consentGuard } from './core/auth/auth.guards';
import { onboardingDone } from './core/onboarding';

export const routes: Routes = [
  // El primer cop es mostra l'onboarding (RF-02); després, directament l'inici.
  {
    path: '',
    pathMatch: 'full',
    redirectTo: () => (onboardingDone() ? '/tabs/inici' : '/benvinguda'),
  },
  {
    path: 'benvinguda',
    loadComponent: () => import('./auth/onboarding.page').then((m) => m.OnboardingPage),
  },
  {
    path: 'login',
    canActivate: [anonymousGuard],
    loadComponent: () => import('./auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'registre',
    canActivate: [anonymousGuard],
    loadComponent: () => import('./auth/register.page').then((m) => m.RegisterPage),
  },
  // Destins dels enllaços dels correus (vegeu apps/api/src/auth/auth.service.ts).
  {
    path: 'verificar-email',
    loadComponent: () => import('./auth/verify-email.page').then((m) => m.VerifyEmailPage),
  },
  {
    path: 'contrasenya-oblidada',
    loadComponent: () => import('./auth/password.pages').then((m) => m.ForgotPasswordPage),
  },
  {
    path: 'restablir-contrasenya',
    loadComponent: () => import('./auth/password.pages').then((m) => m.ResetPasswordPage),
  },
  {
    path: 'tutor',
    loadComponent: () => import('./auth/guardian.page').then((m) => m.GuardianPage),
  },
  {
    path: 'legal/:type',
    loadComponent: () => import('./legal/legal.page').then((m) => m.LegalPage),
  },
  {
    path: 'consentiments',
    canActivate: [authGuard],
    loadComponent: () => import('./legal/consents-review.page').then((m) => m.ConsentsReviewPage),
  },
  {
    path: 'perfil',
    loadComponent: () => import('./profile/profile.page').then((m) => m.ProfilePage),
  },
  // Sessions del pla, valoració i qüestionari final (Fase 3): dades de salud, cal sessió i consentiments.
  {
    path: 'sessio/:id',
    canActivate: [authGuard, consentGuard],
    loadComponent: () => import('./plan/plan-session.page').then((m) => m.PlanSessionPage),
  },
  {
    path: 'sessio/:id/valoracio',
    canActivate: [authGuard, consentGuard],
    loadComponent: () => import('./plan/feedback.page').then((m) => m.FeedbackPage),
  },
  {
    path: 'questionari/:planId',
    canActivate: [authGuard, consentGuard],
    loadComponent: () => import('./plan/questionnaire.page').then((m) => m.QuestionnairePage),
  },
  // Configuració (RF-13, RF-14, Fase 7): les opcions sense dades personals són públiques; els drets
  // només demanen sessió (s'han de poder exercir encara que s'hagi revocat un consentiment).
  {
    path: 'configuracio/xarxes',
    loadComponent: () => import('./settings/info.pages').then((m) => m.SocialPage),
  },
  {
    path: 'configuracio/ajuda',
    loadComponent: () => import('./settings/info.pages').then((m) => m.HelpPage),
  },
  {
    path: 'configuracio/privadesa',
    loadComponent: () => import('./settings/info.pages').then((m) => m.PrivacyPage),
  },
  {
    path: 'configuracio/notificacions',
    canActivate: [authGuard, consentGuard],
    loadComponent: () => import('./settings/info.pages').then((m) => m.NotificationsPage),
  },
  {
    path: 'configuracio/historial',
    canActivate: [authGuard, consentGuard],
    loadComponent: () => import('./settings/info.pages').then((m) => m.HistoryPage),
  },
  {
    path: 'configuracio/drets',
    canActivate: [authGuard],
    loadComponent: () => import('./settings/rights.page').then((m) => m.RightsPage),
  },
  {
    path: 'configuracio/menors',
    canActivate: [authGuard],
    loadComponent: () => import('./settings/wards.pages').then((m) => m.WardsPage),
  },
  {
    path: 'configuracio/menors/:id',
    canActivate: [authGuard],
    loadComponent: () => import('./settings/wards.pages').then((m) => m.WardPage),
  },
  // Destí de l'enllaç del correu de canvi d'email (RF-12).
  {
    path: 'confirmar-email',
    loadComponent: () => import('./settings/confirm-email.page').then((m) => m.ConfirmEmailPage),
  },
  // Exercici del catàleg obert des d'una targeta del xat (contingut públic).
  {
    path: 'exercici/:id',
    loadComponent: () => import('./chat/exercise.page').then((m) => m.ExercisePage),
  },
  {
    path: 'tabs',
    loadChildren: () => import('./tabs/tabs.routes').then((m) => m.TABS_ROUTES),
  },
  { path: '**', redirectTo: '/tabs/inici' },
];
