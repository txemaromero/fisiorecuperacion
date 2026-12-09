import type { Locale } from '@e-rehab/shared';
import type { PushMessage } from './push-sender';

/** Un avís per idioma: `PushService.notify` el construeix amb l'idioma de l'usuari (ADR-052). */
export type PushBuilder = (locale: Locale) => PushMessage;

const message =
  (title: Record<Locale, string>, body: Record<Locale, string>, route: string): PushBuilder =>
  (locale) => ({ title: title[locale], body: body[locale], route });

/**
 * Textos dels avisos push (ADR-049): genèrics, sense dades de salut (ni tractament, ni valoració, ni el
 * contingut del missatge), perquè es veuen a la pantalla bloquejada.
 */
export const PushMessages = {
  chatMessage: (): PushBuilder =>
    message(
      { ca: 'Missatge nou', es: 'Mensaje nuevo', en: 'New message' },
      {
        ca: 'El teu equip de fisioteràpia t’ha escrit al xat.',
        es: 'Tu equipo de fisioterapia te ha escrito en el chat.',
        en: 'Your physiotherapy team has written to you in the chat.',
      },
      '/tabs/xat',
    ),
  teleScheduled: (): PushBuilder =>
    message(
      {
        ca: 'Tele-consulta confirmada',
        es: 'Teleconsulta confirmada',
        en: 'Teleconsultation confirmed',
      },
      {
        ca: 'Toca per veure el dia i l’hora.',
        es: 'Toca para ver el día y la hora.',
        en: 'Tap to see the day and time.',
      },
      '/tabs/tele-fisio',
    ),
  teleRescheduled: (): PushBuilder =>
    message(
      {
        ca: 'Tele-consulta canviada',
        es: 'Teleconsulta modificada',
        en: 'Teleconsultation changed',
      },
      {
        ca: 'Han canviat el dia o l’hora de la teva tele-consulta.',
        es: 'Han cambiado el día o la hora de tu teleconsulta.',
        en: 'The day or time of your teleconsultation has changed.',
      },
      '/tabs/tele-fisio',
    ),
  teleCancelled: (): PushBuilder =>
    message(
      {
        ca: 'Tele-consulta cancel·lada',
        es: 'Teleconsulta cancelada',
        en: 'Teleconsultation cancelled',
      },
      {
        ca: 'Toca per veure’n els detalls.',
        es: 'Toca para ver los detalles.',
        en: 'Tap to see the details.',
      },
      '/tabs/tele-fisio',
    ),
  teleReminder: (): PushBuilder =>
    message(
      {
        ca: 'Recordatori de tele-consulta',
        es: 'Recordatorio de teleconsulta',
        en: 'Teleconsultation reminder',
      },
      {
        ca: 'Tens una tele-consulta d’aquí a menys d’un dia.',
        es: 'Tienes una teleconsulta dentro de menos de un día.',
        en: 'You have a teleconsultation in less than a day.',
      },
      '/tabs/tele-fisio',
    ),
  missedSessions: (): PushBuilder =>
    message(
      {
        ca: 'T’esperem a la propera sessió',
        es: 'Te esperamos en la próxima sesión',
        en: 'See you at your next session',
      },
      {
        ca: 'Fa uns dies que no fas els exercicis. Si tens cap dubte, escriu-nos.',
        es: 'Hace unos días que no haces los ejercicios. Si tienes alguna duda, escríbenos.',
        en: 'You haven’t done your exercises for a few days. If you have any questions, write to us.',
      },
      '/tabs/inici',
    ),
  finalQuestionnaire: (planId: string): PushBuilder =>
    message(
      { ca: 'Qüestionari pendent', es: 'Cuestionario pendiente', en: 'Questionnaire waiting' },
      {
        ca: 'Explica’ns com ha anat el tractament.',
        es: 'Cuéntanos cómo ha ido el tratamiento.',
        en: 'Tell us how the treatment went.',
      },
      `/questionari/${planId}`,
    ),
} as const;
