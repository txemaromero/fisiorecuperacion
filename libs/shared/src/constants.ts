/** Constants de producte i valors per defecte de les regles de negoci. */
export const APP_NAME = 'Fisiorecuperación';
export const APP_TAGLINE = 'FISIOTERÀPIA ONLINE';

/** Edat mínima per fer servir l'app sense tutor (RF-LEG-2). */
export const MIN_AGE_WITHOUT_GUARDIAN = 16;

/** Horari d'atenció del xat per defecte (configurable des del backoffice). ISO weekday: 1 = dilluns. */
export const DEFAULT_CHAT_SCHEDULE = {
  timezone: 'Europe/Madrid',
  opensAt: '08:00',
  closesAt: '20:00',
  weekdays: [1, 2, 3, 4, 5],
} as const;

/** Temps màxim de resposta del xat, en hores. */
export const DEFAULT_CHAT_SLA_HOURS = 48;

/** Llindars del semàfor de SLA a la safata del fisioterapeuta (RF-BO-1), en hores. */
export const SLA_TRAFFIC_LIGHT_HOURS = { green: 24, amber: 48 } as const;

/** Una valoració de sessió igual o inferior a aquest valor genera una alerta. */
export const LOW_RATING_THRESHOLD = 4;

/** Sessions perdudes consecutives que generen una alerta. */
export const MISSED_SESSIONS_ALERT_THRESHOLD = 3;

/** Text d'avís obligatori (RF-LEG-1). */
export const MEDICAL_DISCLAIMER_CA =
  "El contingut d'aquesta APP no substitueix l'atenció personalitzada dels professionals de la salut.";

/** Marca obligatòria per a tot el contingut clínic d'exemple. */
export const DEMO_CONTENT_NOTICE_CA =
  'Contingut de demostració — pendent de validació professional';
