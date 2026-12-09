import { inject } from '@angular/core';
import { type Routes } from '@angular/router';
import { AuthStore } from './core/auth/auth.store';
import { challengeGuard, professionalGuard, roleGuard } from './core/auth/auth.guards';

// Els títols són claus de `common.titles` (I18nTitleStrategy hi afegeix el nom del backoffice).

export const routes: Routes = [
  {
    path: 'login',
    title: 'common.titles.login',
    loadComponent: () => import('./auth/login.page').then((m) => m.LoginPage),
  },
  {
    path: 'login/segon-factor',
    title: 'common.titles.secondFactor',
    canActivate: [challengeGuard],
    loadComponent: () => import('./auth/second-factor.page').then((m) => m.SecondFactorPage),
  },
  {
    path: 'contrasenya-oblidada',
    title: 'common.titles.forgotPassword',
    loadComponent: () => import('./auth/password.pages').then((m) => m.ForgotPasswordPage),
  },
  // Destí de l'enllaç del correu per als professionals (apps/api/src/auth/auth.service.ts).
  {
    path: 'restablir-contrasenya',
    title: 'common.titles.resetPassword',
    loadComponent: () => import('./auth/password.pages').then((m) => m.ResetPasswordPage),
  },
  {
    path: '',
    canActivate: [professionalGuard],
    children: [
      // La pàgina d'entrada depèn del rol: la safata de treball o, per als editors, el catàleg.
      { path: '', pathMatch: 'full', redirectTo: () => inject(AuthStore).homeUrl() },
      {
        path: 'inici',
        title: 'common.titles.home',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./inbox/inbox.page').then((m) => m.InboxPage),
      },
      {
        path: 'metriques',
        title: 'common.titles.metrics',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./metrics/metrics.page').then((m) => m.MetricsPage),
      },
      {
        path: 'pacients',
        title: 'common.titles.patients',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./patients/patients.pages').then((m) => m.PatientsPage),
      },
      {
        path: 'pacients/:id',
        title: 'common.titles.patient',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./patients/patients.pages').then((m) => m.PatientDetailPage),
      },
      {
        path: 'pacients/:id/valoracions/:assessmentId',
        title: 'common.titles.assessment',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () =>
          import('./assessments/assessment-form.page').then((m) => m.AssessmentFormPage),
      },
      {
        path: 'pacients/:id/nou-pla',
        title: 'common.titles.newPlan',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./plans/new-plan.page').then((m) => m.NewPlanPage),
      },
      {
        path: 'plans/:id',
        title: 'common.titles.plan',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./plans/plan-detail.page').then((m) => m.PlanDetailPage),
      },
      {
        path: 'plans/:id/editar',
        title: 'common.titles.editPlan',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./plans/plan-edit.page').then((m) => m.PlanEditPage),
      },
      {
        path: 'xat',
        title: 'common.titles.chat',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./chat/chat-list.page').then((m) => m.ChatListPage),
      },
      {
        path: 'xat/:id',
        title: 'common.titles.conversation',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./chat/conversation.page').then((m) => m.ConversationPage),
      },
      {
        path: 'tele-consultes',
        title: 'common.titles.tele',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./tele/tele.page').then((m) => m.TelePage),
      },
      {
        path: 'alertes',
        title: 'common.titles.alerts',
        canActivate: [roleGuard('PHYSIO', 'ADMIN')],
        loadComponent: () => import('./alerts/alerts.page').then((m) => m.AlertsPage),
      },
      // Catàleg (RF-BO-6): els editors creen i publiquen; els fisioterapeutes revisen i validen.
      {
        path: 'cataleg',
        title: 'common.titles.catalog',
        canActivate: [roleGuard('CONTENT_EDITOR', 'PHYSIO', 'ADMIN')],
        loadComponent: () => import('./catalog/catalog.page').then((m) => m.CatalogPage),
      },
      {
        path: 'cataleg/exercicis/:id',
        title: 'common.titles.exercise',
        canActivate: [roleGuard('CONTENT_EDITOR', 'PHYSIO', 'ADMIN')],
        loadComponent: () => import('./catalog/exercise-edit.page').then((m) => m.ExerciseEditPage),
      },
      {
        path: 'cataleg/tractaments/:id',
        title: 'common.titles.treatment',
        canActivate: [roleGuard('CONTENT_EDITOR', 'PHYSIO', 'ADMIN')],
        loadComponent: () =>
          import('./catalog/treatment-edit.page').then((m) => m.TreatmentEditPage),
      },
      // Administració (RF-BO-7, RF-BO-8).
      {
        path: 'questionaris',
        title: 'common.titles.questionnaires',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () =>
          import('./questionnaires/questionnaires.page').then((m) => m.QuestionnairesPage),
      },
      {
        path: 'administracio/usuaris',
        title: 'common.titles.users',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./admin/users.page').then((m) => m.UsersPage),
      },
      {
        path: 'administracio/textos-legals',
        title: 'common.titles.legal',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./admin/legal.page').then((m) => m.LegalPage),
      },
      {
        path: 'administracio/ajustos',
        title: 'common.titles.settings',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./admin/settings.page').then((m) => m.SettingsPage),
      },
      {
        path: 'administracio/respostes-rapides',
        title: 'common.titles.quickReplies',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./admin/quick-replies.page').then((m) => m.QuickRepliesPage),
      },
      {
        path: 'administracio/auditoria',
        title: 'common.titles.audit',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./admin/audit.page').then((m) => m.AuditPage),
      },
      // Destí de l'enllaç del correu al DPD (apps/api/src/users/rights.service.ts).
      {
        path: 'drets',
        title: 'common.titles.rights',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./admin/rights.page').then((m) => m.RightsPage),
      },
      {
        path: 'estudi',
        title: 'common.titles.study',
        canActivate: [roleGuard('ADMIN')],
        loadComponent: () => import('./study/study.page').then((m) => m.StudyPage),
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
