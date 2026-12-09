import { defineTexts } from '../define';

/**
 * Textos de l'àrea `alerts` del backoffice (ADR-059): safata d'alertes i resolució. Els tipus
 * d'alerta i les accions de resolució són a `plans.alertType` i `plans.resolution` (`plan-labels.ts`).
 */
export const alerts = defineTexts({
  ca: {
    title: 'Alertes',
    filter: 'Estat de les alertes',
    open: 'Obertes',
    resolved: 'Resoltes',
    loading: 'Carregant les alertes',
    openChat: 'Obrir el xat',
    /** Comentari del pacient, entre cometes. */
    quote: '«{{text}}»',
    resolvedOn: 'Resolta el {{date}}: {{action}}',
    action: 'Acció feta',
    note: 'Nota (opcional)',
    resolve: 'Marcar com a resolta',
    emptyOpen: 'No hi ha cap alerta oberta.',
    emptyResolved: 'Encara no hi ha alertes resoltes.',
    chooseAction: 'Tria quina acció has fet.',
    resolvedDone: 'Alerta resolta.',
    dismiss: 'D’acord',
    /** Parts del resum d'una alerta (separades per « · »). */
    summary: {
      rating: 'valoració {{rating}}/10',
      doubt: 'amb dubte o problema',
      attachments: {
        one: '{{count}} adjunt',
        other: '{{count}} adjunts',
      },
      missed: {
        one: '{{count}} sessió perduda seguida',
        other: '{{count}} sessions perdudes seguides',
      },
      unanswered: {
        one: '{{count}} hora sense resposta al xat',
        other: '{{count}} hores sense resposta al xat',
      },
    },
  },
  es: {
    title: 'Alertas',
    filter: 'Estado de las alertas',
    open: 'Abiertas',
    resolved: 'Resueltas',
    loading: 'Cargando las alertas',
    openChat: 'Abrir el chat',
    quote: '«{{text}}»',
    resolvedOn: 'Resuelta el {{date}}: {{action}}',
    action: 'Acción realizada',
    note: 'Nota (opcional)',
    resolve: 'Marcar como resuelta',
    emptyOpen: 'No hay ninguna alerta abierta.',
    emptyResolved: 'Todavía no hay alertas resueltas.',
    chooseAction: 'Elige qué acción has realizado.',
    resolvedDone: 'Alerta resuelta.',
    dismiss: 'De acuerdo',
    summary: {
      rating: 'valoración {{rating}}/10',
      doubt: 'con duda o problema',
      attachments: {
        one: '{{count}} adjunto',
        other: '{{count}} adjuntos',
      },
      missed: {
        one: '{{count}} sesión perdida seguida',
        other: '{{count}} sesiones perdidas seguidas',
      },
      unanswered: {
        one: '{{count}} hora sin respuesta en el chat',
        other: '{{count}} horas sin respuesta en el chat',
      },
    },
  },
  en: {
    title: 'Alerts',
    filter: 'Alert status',
    open: 'Open',
    resolved: 'Resolved',
    loading: 'Loading the alerts',
    openChat: 'Open the chat',
    quote: '“{{text}}”',
    resolvedOn: 'Resolved on {{date}}: {{action}}',
    action: 'Action taken',
    note: 'Note (optional)',
    resolve: 'Mark as resolved',
    emptyOpen: 'There are no open alerts.',
    emptyResolved: 'There are no resolved alerts yet.',
    chooseAction: 'Choose the action you took.',
    resolvedDone: 'Alert resolved.',
    dismiss: 'OK',
    summary: {
      rating: 'rating {{rating}}/10',
      doubt: 'with a question or problem',
      attachments: {
        one: '{{count}} attachment',
        other: '{{count}} attachments',
      },
      missed: {
        one: '{{count}} missed session in a row',
        other: '{{count}} missed sessions in a row',
      },
      unanswered: {
        one: '{{count}} hour without a reply in the chat',
        other: '{{count}} hours without a reply in the chat',
      },
    },
  },
});
