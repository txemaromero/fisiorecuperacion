import { defineTexts } from '../define';

/** Textos de l'àrea `inbox` del backoffice (ADR-059): safata de treball (pàgina d'inici). */
export const inbox = defineTexts({
  ca: {
    title: 'Safata de treball',
    greeting: 'Hola, {{name}}.',
    pending: {
      one: 'Tens {{count}} tasca pendent.',
      other: 'Tens {{count}} tasques pendents.',
    },
    nothingPending: 'No tens res pendent.',
    loading: 'Carregant la safata',
    refresh: 'Actualitzar la safata',
    conversations: {
      title: 'Converses sense resposta ({{count}})',
      legend:
        'Semàfor del SLA: verd, menys de {{amber}} h; ambre, de {{amber}} a {{sla}} h; vermell, {{sla}} h o més.',
      since: 'des del {{date}}',
      empty: 'Cap conversa espera resposta.',
    },
    sla: {
      GREEN: 'Verd',
      AMBER: 'Ambre',
      RED: 'Vermell',
      waiting: '{{hours}} h sense resposta',
      lessThanOne: 'menys d’1 h sense resposta',
    },
    alerts: {
      title: 'Alertes obertes ({{count}})',
      empty: 'No hi ha cap alerta oberta.',
    },
    tele: {
      title: 'Tele-consultes per confirmar ({{count}})',
      requested: 'sol·licitada {{age}}',
      empty: 'No hi ha cap tele-consulta per confirmar.',
    },
    decisions: {
      title: 'Decisions pendents ({{count}})',
      intro: 'Qüestionaris finals responsos que esperen la teva decisió sobre el pla.',
      submitted: 'qüestionari respost {{age}}',
      empty: 'No hi ha cap qüestionari final pendent de decisió.',
    },
    age: {
      lessThanHour: 'fa menys d’1 h',
      hours: 'fa {{count}} h',
      days: {
        one: 'fa {{count}} dia',
        other: 'fa {{count}} dies',
      },
    },
  },
  es: {
    title: 'Bandeja de trabajo',
    greeting: 'Hola, {{name}}.',
    pending: {
      one: 'Tienes {{count}} tarea pendiente.',
      other: 'Tienes {{count}} tareas pendientes.',
    },
    nothingPending: 'No tienes nada pendiente.',
    loading: 'Cargando la bandeja',
    refresh: 'Actualizar la bandeja',
    conversations: {
      title: 'Conversaciones sin respuesta ({{count}})',
      legend:
        'Semáforo del SLA: verde, menos de {{amber}} h; ámbar, de {{amber}} a {{sla}} h; rojo, {{sla}} h o más.',
      since: 'desde el {{date}}',
      empty: 'Ninguna conversación espera respuesta.',
    },
    sla: {
      GREEN: 'Verde',
      AMBER: 'Ámbar',
      RED: 'Rojo',
      waiting: '{{hours}} h sin respuesta',
      lessThanOne: 'menos de 1 h sin respuesta',
    },
    alerts: {
      title: 'Alertas abiertas ({{count}})',
      empty: 'No hay ninguna alerta abierta.',
    },
    tele: {
      title: 'Teleconsultas por confirmar ({{count}})',
      requested: 'solicitada {{age}}',
      empty: 'No hay ninguna teleconsulta por confirmar.',
    },
    decisions: {
      title: 'Decisiones pendientes ({{count}})',
      intro: 'Cuestionarios finales respondidos que esperan tu decisión sobre el plan.',
      submitted: 'cuestionario respondido {{age}}',
      empty: 'No hay ningún cuestionario final pendiente de decisión.',
    },
    age: {
      lessThanHour: 'hace menos de 1 h',
      hours: 'hace {{count}} h',
      days: {
        one: 'hace {{count}} día',
        other: 'hace {{count}} días',
      },
    },
  },
  en: {
    title: 'Work queue',
    greeting: 'Hello, {{name}}.',
    pending: {
      one: 'You have {{count}} pending task.',
      other: 'You have {{count}} pending tasks.',
    },
    nothingPending: 'You have nothing pending.',
    loading: 'Loading the work queue',
    refresh: 'Refresh the work queue',
    conversations: {
      title: 'Unanswered conversations ({{count}})',
      legend:
        'SLA traffic light: green, under {{amber}} h; amber, {{amber}} to {{sla}} h; red, {{sla}} h or more.',
      since: 'since {{date}}',
      empty: 'No conversation is waiting for a reply.',
    },
    sla: {
      GREEN: 'Green',
      AMBER: 'Amber',
      RED: 'Red',
      waiting: 'unanswered for {{hours}} h',
      lessThanOne: 'unanswered for less than 1 h',
    },
    alerts: {
      title: 'Open alerts ({{count}})',
      empty: 'There are no open alerts.',
    },
    tele: {
      title: 'Teleconsultations to confirm ({{count}})',
      requested: 'requested {{age}}',
      empty: 'There are no teleconsultations to confirm.',
    },
    decisions: {
      title: 'Pending decisions ({{count}})',
      intro: 'Answered final questionnaires waiting for your decision on the plan.',
      submitted: 'questionnaire answered {{age}}',
      empty: 'There are no final questionnaires waiting for a decision.',
    },
    age: {
      lessThanHour: 'less than 1 h ago',
      hours: '{{count}} h ago',
      days: {
        one: '{{count}} day ago',
        other: '{{count}} days ago',
      },
    },
  },
});
