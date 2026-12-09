/*
 * Textos compartits en català, castellà i anglès (ADR-051, ADR-052): la app, l'API (correus i avisos) i,
 * a la Fase 8, el backoffice. El català és la font i l'alternativa quan falta una traducció.
 */
import type { DataRightsRequestType } from './account.js';
import type { ApiErrorBody, ApiErrorCode } from './auth.js';
import type { ChatSettings } from './chat.js';
import { DEMO_CONTENT_NOTICE_CA, MEDICAL_DISCLAIMER_CA } from './constants.js';
import { isoWeekdayCa, longDateCa, MONTHS_CA, WEEKDAYS_CA } from './dates.js';
import { DEFAULT_LOCALE, isSupportedLocale, type Locale } from './locale.js';
import { NOTIFICATION_SOUND_LABELS_CA, type NotificationSound } from './plans.js';
import {
  MEETING_PROVIDER_CA,
  type MeetingProviderKind,
  SLOT_PERIOD_CA,
  type SlotPeriod,
  TELECONSULTATION_STATUS_CA,
  type TeleconsultationStatus,
} from './teleconsultations.js';

/** Etiqueta BCP 47 per a `Intl` (dates, números) i `<html lang>`. */
export const INTL_LOCALE: Record<Locale, string> = { ca: 'ca-ES', es: 'es-ES', en: 'en-GB' };

/** Noms dels idiomes en el mateix idioma (selector d'idioma, RF-13). */
export const LOCALE_NAMES: Record<Locale, string> = {
  ca: 'Català',
  es: 'Castellano',
  en: 'English',
};

/** Primer idioma suportat d'una capçalera `Accept-Language` (`es-ES,es;q=0.9,en;q=0.8`). */
export function localeFromHeader(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const tags = header
    .split(',')
    .map((part) => {
      const [tag, ...params] = part.trim().split(';');
      const q = params.find((p) => p.trim().startsWith('q='));
      return { tag: (tag ?? '').toLowerCase(), q: q ? Number(q.trim().slice(2)) : 1 };
    })
    .filter((t) => t.tag && !Number.isNaN(t.q))
    .sort((a, b) => b.q - a.q);
  for (const { tag } of tags) {
    const base = tag.split('-')[0] ?? '';
    if (isSupportedLocale(base)) return base;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Dates
// ---------------------------------------------------------------------------

export const MONTHS: Record<Locale, readonly string[]> = {
  ca: MONTHS_CA,
  es: [
    'enero',
    'febrero',
    'marzo',
    'abril',
    'mayo',
    'junio',
    'julio',
    'agosto',
    'septiembre',
    'octubre',
    'noviembre',
    'diciembre',
  ],
  en: [
    'January',
    'February',
    'March',
    'April',
    'May',
    'June',
    'July',
    'August',
    'September',
    'October',
    'November',
    'December',
  ],
};

export const WEEKDAYS: Record<Locale, readonly string[]> = {
  ca: WEEKDAYS_CA,
  es: ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'],
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
};

/** «dilluns, 16 de novembre» · «lunes, 16 de noviembre» · «Monday, 16 November». */
export function longDate(date: string, locale: Locale = DEFAULT_LOCALE): string {
  if (locale === 'ca') return longDateCa(date);
  const [, m, d] = date.split('-').map(Number);
  const weekday = WEEKDAYS[locale][isoWeekdayCa(date) - 1];
  const month = MONTHS[locale][(m ?? 1) - 1];
  return locale === 'es' ? `${weekday}, ${d} de ${month}` : `${weekday}, ${d} ${month}`;
}

// ---------------------------------------------------------------------------
// Errors de l'API (ADR-052, ADR-089: el servidor respon en l'idioma de la petició)
// ---------------------------------------------------------------------------

/** `ACCOUNT_LOCKED` es compon amb els minuts que falten (`lockedMessage`). */
type Messages = Record<Exclude<ApiErrorCode, 'ACCOUNT_LOCKED'>, string>;

/**
 * Text genèric de cada codi en cada idioma. El fa servir l'API quan l'error no és seu (una ruta que no
 * existeix, el límit de peticions) i el client quan el servidor no envia missatge.
 */
const ERRORS: Record<Locale, Messages> = {
  ca: {
    INVALID_CREDENTIALS: "L'email o la contrasenya no són correctes.",
    ACCOUNT_BLOCKED: "El compte està bloquejat. Escriu-nos a l'adreça de suport.",
    EMAIL_NOT_VERIFIED:
      "Encara no has confirmat el correu. Revisa la safata d'entrada (i el correu brossa).",
    GUARDIAN_REQUIRED:
      "El compte està pendent que la teva mare, el teu pare o el teu tutor l'autoritzi des del correu que ha rebut.",
    GUARDIAN_EMAIL_REQUIRED:
      'Com que tens menys de 16 anys, cal l’email de la teva mare, el teu pare o el teu tutor (diferent del teu).',
    GUARDIAN_LOGIN_REQUIRED: 'Inicia sessió amb el compte que té aquest email per continuar.',
    INVALID_TOKEN: "L'enllaç no és vàlid o ha caducat.",
    SESSION_EXPIRED: 'La sessió ha caducat. Torna a iniciar sessió.',
    INVALID_MFA_CODE: 'El codi no és correcte. Comprova que el rellotge del mòbil estigui en hora.',
    MFA_ALREADY_ENABLED: 'El segon factor ja està activat.',
    CONSENT_REQUIRED: 'Cal acceptar els consentiments obligatoris per continuar.',
    CONSENT_OUTDATED:
      "S'ha publicat una versió nova d'algun text legal. Torna a carregar la pàgina.",
    VALIDATION_FAILED: 'Revisa les dades del formulari.',
    RATE_LIMITED: 'Massa intents seguits. Espera un minut i torna-ho a provar.',
    INVALID_GOOGLE_TOKEN: "No s'ha pogut verificar el compte de Google.",
    GOOGLE_DISABLED: "L'inici de sessió amb Google no està disponible.",
    FORBIDDEN: 'No tens permís per fer aquesta acció.',
    NOT_FOUND: "No s'ha trobat el que busques.",
    CSRF_HEADER_MISSING: 'La petició no és vàlida. Torna a carregar la pàgina.',
    MFA_REQUIRED: 'Escriu el codi de verificació.',
    INVALID_TRANSITION: 'Aquest canvi d’estat no està permès.',
    CONFLICT: "No s'ha pogut desar perquè les dades han canviat. Torna-ho a provar.",
    MEDIA_REJECTED: 'El fitxer no és vàlid o és massa gran.',
    PLAN_CONFLICT: 'Ja hi ha un pla actiu per a aquest tractament.',
    SESSION_NOT_AVAILABLE: 'Aquesta sessió no està disponible ara mateix.',
    CHAT_READ_ONLY: 'Pots llegir aquesta conversa, però no escriure-hi.',
    SELF_VALIDATION:
      'No pots validar el teu propi contingut: l’ha de validar un altre professional.',
    CONTENT_NOT_EDITABLE: 'Només es pot editar en esborrany.',
    CONTENT_INCOMPLETE: 'Falten dades per publicar aquest contingut.',
    PAYLOAD_TOO_LARGE: 'Les dades enviades són massa grans.',
    INTERNAL_ERROR: 'Hi ha hagut un error inesperat. Torna-ho a provar.',
  },
  es: {
    VALIDATION_FAILED: 'Revisa los datos del formulario.',
    INVALID_CREDENTIALS: 'El email o la contraseña no son correctos.',
    ACCOUNT_BLOCKED: 'La cuenta está bloqueada. Escríbenos a la dirección de soporte.',
    EMAIL_NOT_VERIFIED:
      'Todavía no has confirmado el correo. Revisa la bandeja de entrada (y el correo no deseado).',
    GUARDIAN_REQUIRED:
      'La cuenta está pendiente de que tu madre, tu padre o tu tutor la autorice desde el correo que ha recibido.',
    GUARDIAN_EMAIL_REQUIRED:
      'Como tienes menos de 16 años, necesitamos el email de tu madre, tu padre o tu tutor (distinto del tuyo).',
    GUARDIAN_LOGIN_REQUIRED: 'Inicia sesión con la cuenta que tiene este email para continuar.',
    INVALID_TOKEN: 'El enlace no es válido o ha caducado.',
    SESSION_EXPIRED: 'La sesión ha caducado. Vuelve a iniciar sesión.',
    CSRF_HEADER_MISSING: 'La petición no es válida. Vuelve a cargar la página.',
    MFA_REQUIRED: 'Introduce el código de verificación.',
    MFA_ALREADY_ENABLED: 'El segundo factor ya está activado.',
    INVALID_MFA_CODE: 'El código no es correcto. Comprueba que el reloj del móvil esté en hora.',
    CONSENT_REQUIRED: 'Tienes que aceptar los consentimientos obligatorios para continuar.',
    CONSENT_OUTDATED:
      'Se ha publicado una versión nueva de algún texto legal. Vuelve a cargar la página.',
    GOOGLE_DISABLED: 'El inicio de sesión con Google no está disponible.',
    INVALID_GOOGLE_TOKEN: 'No se ha podido verificar la cuenta de Google.',
    FORBIDDEN: 'No tienes permiso para hacer esta acción.',
    NOT_FOUND: 'No se ha encontrado lo que buscas.',
    RATE_LIMITED: 'Demasiados intentos seguidos. Espera un minuto y vuelve a intentarlo.',
    INVALID_TRANSITION: 'Este cambio de estado no está permitido.',
    CONFLICT: 'No se ha podido guardar porque los datos han cambiado. Vuelve a intentarlo.',
    MEDIA_REJECTED: 'El archivo no es válido o es demasiado grande.',
    PLAN_CONFLICT: 'Ya hay un plan activo para este tratamiento.',
    SESSION_NOT_AVAILABLE: 'Esta sesión no está disponible ahora mismo.',
    CHAT_READ_ONLY: 'Puedes leer esta conversación, pero no escribir en ella.',
    SELF_VALIDATION: 'No puedes validar tu propio contenido: debe validarlo otro profesional.',
    CONTENT_NOT_EDITABLE: 'Solo se puede editar en borrador.',
    CONTENT_INCOMPLETE: 'Faltan datos para publicar este contenido.',
    PAYLOAD_TOO_LARGE: 'Los datos enviados son demasiado grandes.',
    INTERNAL_ERROR: 'Ha habido un error inesperado. Vuelve a intentarlo.',
  },
  en: {
    VALIDATION_FAILED: 'Please check the form.',
    INVALID_CREDENTIALS: 'The email or password is incorrect.',
    ACCOUNT_BLOCKED: 'Your account is blocked. Please write to the support address.',
    EMAIL_NOT_VERIFIED: 'You haven’t confirmed your email yet. Check your inbox (and spam folder).',
    GUARDIAN_REQUIRED:
      'Your account is waiting for your mother, father or guardian to authorise it from the email they received.',
    GUARDIAN_EMAIL_REQUIRED:
      'As you are under 16, we need the email of your mother, father or guardian (different from yours).',
    GUARDIAN_LOGIN_REQUIRED: 'Sign in with the account that has this email to continue.',
    INVALID_TOKEN: 'The link is not valid or has expired.',
    SESSION_EXPIRED: 'Your session has expired. Please sign in again.',
    CSRF_HEADER_MISSING: 'The request is not valid. Please reload the page.',
    MFA_REQUIRED: 'Enter the verification code.',
    MFA_ALREADY_ENABLED: 'Two-factor authentication is already enabled.',
    INVALID_MFA_CODE: 'The code is incorrect. Check that your phone’s clock is right.',
    CONSENT_REQUIRED: 'You need to accept the required consents to continue.',
    CONSENT_OUTDATED: 'A new version of a legal text has been published. Please reload the page.',
    GOOGLE_DISABLED: 'Signing in with Google is not available.',
    INVALID_GOOGLE_TOKEN: 'We couldn’t verify your Google account.',
    FORBIDDEN: 'You don’t have permission to do this.',
    NOT_FOUND: 'We couldn’t find what you are looking for.',
    RATE_LIMITED: 'Too many attempts in a row. Wait a minute and try again.',
    INVALID_TRANSITION: 'This status change is not allowed.',
    CONFLICT: 'This couldn’t be saved because the data has changed. Please try again.',
    MEDIA_REJECTED: 'The file is not valid or is too large.',
    PLAN_CONFLICT: 'There is already an active plan for this treatment.',
    SESSION_NOT_AVAILABLE: 'This session is not available right now.',
    CHAT_READ_ONLY: 'You can read this conversation, but not write in it.',
    SELF_VALIDATION:
      'You can’t validate your own content: another professional has to validate it.',
    CONTENT_NOT_EDITABLE: 'Only drafts can be edited.',
    CONTENT_INCOMPLETE: 'Some information is missing before this content can be published.',
    PAYLOAD_TOO_LARGE: 'The data you sent is too large.',
    INTERNAL_ERROR: 'Something went wrong. Please try again.',
  },
};

/** Codis que tenen text propi en cada idioma (per als tests). */
export function knownErrorCodes(locale: Locale): ApiErrorCode[] {
  return Object.keys(ERRORS[locale]) as ApiErrorCode[];
}

/**
 * Codis en què la app mostra el seu text, més orientat a l'usuari, en lloc del missatge del servidor
 * (p. ex., què ha de fer si no ha confirmat el correu).
 */
const APP_TEXT_CODES: ReadonlySet<ApiErrorCode> = new Set<ApiErrorCode>([
  'INVALID_CREDENTIALS',
  'ACCOUNT_BLOCKED',
  'EMAIL_NOT_VERIFIED',
  'GUARDIAN_REQUIRED',
  'GUARDIAN_EMAIL_REQUIRED',
  'GUARDIAN_LOGIN_REQUIRED',
  'INVALID_TOKEN',
  'SESSION_EXPIRED',
  'INVALID_MFA_CODE',
  'MFA_ALREADY_ENABLED',
  'CONSENT_REQUIRED',
  'CONSENT_OUTDATED',
  'VALIDATION_FAILED',
  'RATE_LIMITED',
  'INVALID_GOOGLE_TOKEN',
  'GOOGLE_DISABLED',
  'FORBIDDEN',
  'NOT_FOUND',
]);

export const NETWORK_ERROR: Record<Locale, string> = {
  ca: "No s'ha pogut connectar amb el servidor. Comprova la connexió.",
  es: 'No se ha podido conectar con el servidor. Comprueba la conexión.',
  en: 'We couldn’t reach the server. Please check your connection.',
};

export const UNEXPECTED_ERROR: Record<Locale, string> = {
  ca: 'Hi ha hagut un error inesperat. Torna-ho a provar.',
  es: 'Ha habido un error inesperado. Vuelve a intentarlo.',
  en: 'Something went wrong. Please try again.',
};

function lockedMessage(minutes: number, locale: Locale): string {
  switch (locale) {
    case 'es':
      return `Demasiados intentos fallidos. Vuelve a intentarlo dentro de ${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}.`;
    case 'en':
      return `Too many failed attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
    default:
      return `Massa intents fallits. Torna-ho a provar d'aquí a ${minutes} ${minutes === 1 ? 'minut' : 'minuts'}.`;
  }
}

/** Text genèric d'un codi d'error (o el d'error inesperat si no en té). */
export function errorText(code: ApiErrorCode, locale: Locale = DEFAULT_LOCALE): string {
  return (
    (ERRORS[locale] as Partial<Record<ApiErrorCode, string>>)[code] ?? UNEXPECTED_ERROR[locale]
  );
}

/**
 * Missatge per a un error de l'API en l'idioma de l'usuari (ADR-089). El servidor ja respon en l'idioma
 * de la petició (la capçalera `Accept-Language`): es mostra el seu missatge, que és el més concret, llevat
 * dels codis que tenen un text propi de la app (`APP_TEXT_CODES`). Si no n'hi ha, el genèric del codi.
 */
export function apiErrorMessage(body: ApiErrorBody, locale: Locale = DEFAULT_LOCALE): string {
  if (body.code === 'ACCOUNT_LOCKED') {
    const seconds = Number(body.details?.['retryAfterSeconds'] ?? 60);
    return lockedMessage(Math.max(1, Math.ceil(seconds / 60)), locale);
  }
  if (APP_TEXT_CODES.has(body.code)) return errorText(body.code, locale);
  return body.message?.trim() || errorText(body.code, locale);
}

// ---------------------------------------------------------------------------
// Avisos i etiquetes
// ---------------------------------------------------------------------------

/** Avís obligatori (RF-LEG-1). */
export const MEDICAL_DISCLAIMER: Record<Locale, string> = {
  ca: MEDICAL_DISCLAIMER_CA,
  es: 'El contenido de esta APP no sustituye la atención personalizada de los profesionales de la salud.',
  en: 'The content of this APP does not replace personalised care from health professionals.',
};

/** Marca del contingut clínic d'exemple en cada idioma (el catàleg de demostració la porta en tots). */
export const DEMO_CONTENT_NOTICE: Record<Locale, string> = {
  ca: DEMO_CONTENT_NOTICE_CA,
  es: 'Contenido de demostración — pendiente de validación profesional',
  en: 'Demo content — pending professional validation',
};

/** Si un text (de qualsevol idioma) porta la marca de demostració. */
export function hasDemoContentNotice(text: string): boolean {
  return Object.values(DEMO_CONTENT_NOTICE).some((notice) => text.includes(notice));
}

export const EMERGENCY_NOTICE: Record<Locale, string> = {
  ca: "El xat no és un servei d'urgències. Si és una urgència, truca al 112.",
  es: 'El chat no es un servicio de urgencias. Si es una urgencia, llama al 112.',
  en: 'The chat is not an emergency service. In an emergency, call 112.',
};

export const TELECONSULTATION_STATUS_LABELS: Record<
  Locale,
  Record<TeleconsultationStatus, string>
> = {
  ca: TELECONSULTATION_STATUS_CA,
  es: {
    REQUESTED: 'Pendiente de confirmar',
    SCHEDULED: 'Programada',
    COMPLETED: 'Hecha',
    CANCELLED: 'Cancelada',
    NO_SHOW: 'No presentado',
  },
  en: {
    REQUESTED: 'Waiting for confirmation',
    SCHEDULED: 'Scheduled',
    COMPLETED: 'Done',
    CANCELLED: 'Cancelled',
    NO_SHOW: 'No-show',
  },
};

export const SLOT_PERIOD_LABELS: Record<Locale, Record<SlotPeriod, string>> = {
  ca: SLOT_PERIOD_CA,
  es: {
    MORNING: 'Mañana (9–13 h)',
    MIDDAY: 'Mediodía (13–16 h)',
    AFTERNOON: 'Tarde (16–20 h)',
  },
  en: { MORNING: 'Morning (9–13 h)', MIDDAY: 'Midday (13–16 h)', AFTERNOON: 'Afternoon (16–20 h)' },
};

export const MEETING_PROVIDER_LABELS: Record<Locale, Record<MeetingProviderKind, string>> = {
  ca: MEETING_PROVIDER_CA,
  es: { ZOOM: 'Zoom', MEET: 'Google Meet', OTHER: 'Otro' },
  en: { ZOOM: 'Zoom', MEET: 'Google Meet', OTHER: 'Other' },
};

export const NOTIFICATION_SOUND_LABELS: Record<Locale, Record<NotificationSound, string>> = {
  ca: NOTIFICATION_SOUND_LABELS_CA,
  es: { default: 'El del dispositivo', campana: 'Campana', marimba: 'Marimba', suau: 'Suave' },
  en: { default: 'Device default', campana: 'Bell', marimba: 'Marimba', suau: 'Soft' },
};

/** «15 minuts abans» · «15 minutos antes» · «15 minutes before». */
export function advanceLabel(minutes: number, locale: Locale = DEFAULT_LOCALE): string {
  const units: Record<Locale, [string, string, string, string, string, string, string]> = {
    ca: ['dia', 'dies', 'hora', 'hores', 'minut', 'minuts', 'abans'],
    es: ['día', 'días', 'hora', 'horas', 'minuto', 'minutos', 'antes'],
    en: ['day', 'days', 'hour', 'hours', 'minute', 'minutes', 'before'],
  };
  const [day, days, hour, hours, min, mins, before] = units[locale];
  let value: number;
  let unit: string;
  if (minutes >= 1440 && minutes % 1440 === 0) {
    value = minutes / 1440;
    unit = value === 1 ? day : days;
  } else if (minutes >= 60 && minutes % 60 === 0) {
    value = minutes / 60;
    unit = value === 1 ? hour : hours;
  } else {
    value = minutes;
    unit = value === 1 ? min : mins;
  }
  return `${value} ${unit} ${before}`;
}

// ---------------------------------------------------------------------------
// Horari del xat (RF-09)
// ---------------------------------------------------------------------------

const CHAT_WORDS: Record<
  Locale,
  {
    none: string;
    everyDay: string;
    range: (from: string, to: string) => string;
    allDay: string;
    hours: (open: string, close: string) => string;
    and: string;
  }
> = {
  ca: {
    none: 'ara mateix sense horari d’atenció',
    everyDay: 'cada dia',
    range: (from, to) => `de ${from} a ${to}`,
    allDay: 'tot el dia',
    hours: (open, close) => `de ${open} a ${close}`,
    and: ', ',
  },
  es: {
    none: 'ahora mismo sin horario de atención',
    everyDay: 'todos los días',
    range: (from, to) => `de ${from} a ${to}`,
    allDay: 'todo el día',
    hours: (open, close) => `de ${open} a ${close}`,
    and: ', ',
  },
  en: {
    none: 'currently without opening hours',
    everyDay: 'every day',
    range: (from, to) => `${from} to ${to}`,
    allDay: 'all day',
    hours: (open, close) => `${open} to ${close}`,
    and: ', ',
  },
};

const hour = (time: string) => time.replace(/^0(\d)/, '$1');

/** «de dilluns a divendres, de 8:00 a 20:00» en l'idioma indicat. */
export function chatHoursText(
  settings: Pick<ChatSettings, 'openDays' | 'openTime' | 'closeTime'>,
  locale: Locale = DEFAULT_LOCALE,
): string {
  const words = CHAT_WORDS[locale];
  const names = WEEKDAYS[locale];
  const days = [...settings.openDays].sort((a, b) => a - b);
  if (days.length === 0) return words.none;
  const consecutive = days.every((d, i) => i === 0 || d === days[i - 1]! + 1);
  const dayText =
    days.length === 7
      ? words.everyDay
      : consecutive && days.length > 2
        ? words.range(names[days[0]! - 1]!, names[days.at(-1)! - 1]!)
        : days.map((d) => names[d - 1]).join(words.and);
  const allDay = settings.openTime === '00:00' && settings.closeTime === '24:00';
  return allDay
    ? `${dayText}, ${words.allDay}`
    : `${dayText}, ${words.hours(hour(settings.openTime), hour(settings.closeTime))}`;
}

/** «2 dies» · «2 días» · «2 days». */
export function slaText(slaHours: number, locale: Locale = DEFAULT_LOCALE): string {
  const [day, days, hours] =
    locale === 'es'
      ? ['día', 'días', 'horas']
      : locale === 'en'
        ? ['day', 'days', 'hours']
        : ['dia', 'dies', 'hores'];
  if (slaHours % 24 === 0) {
    const n = slaHours / 24;
    return `${n} ${n === 1 ? day : days}`;
  }
  return `${slaHours} ${hours}`;
}

/** Resposta automàtica fora d'horari (RF-09), en l'idioma del pacient. */
export function autoReply(settings: ChatSettings, locale: Locale = DEFAULT_LOCALE): string {
  const when = chatHoursText(settings, locale);
  const sla = slaText(settings.slaHours, locale);
  switch (locale) {
    case 'es':
      return `Gracias por el mensaje. Ahora estamos fuera del horario de atención (${when}). Te responderemos lo antes posible y, como máximo, en ${sla}. Si es una urgencia, llama al 112.`;
    case 'en':
      return `Thank you for your message. We are currently outside our opening hours (${when}). We will reply as soon as we can, within ${sla} at the latest. In an emergency, call 112.`;
    default:
      return `Gràcies pel missatge. Ara som fora de l'horari d'atenció (${when}). Et respondrem tan aviat com puguem i, com a màxim, en ${sla}. Si és una urgència, truca al 112.`;
  }
}

/** Tipus de sol·licitud de dret (art. 16, 18 i 21 RGPD; ADR-056, ADR-062). */
export const DATA_RIGHTS_TYPE_LABELS: Record<Locale, Record<DataRightsRequestType, string>> = {
  ca: {
    OBJECTION: 'Oposició al tractament',
    RESTRICTION: 'Limitació del tractament',
    RECTIFICATION: 'Rectificació',
    OTHER: 'Altres',
  },
  es: {
    OBJECTION: 'Oposición al tratamiento',
    RESTRICTION: 'Limitación del tratamiento',
    RECTIFICATION: 'Rectificación',
    OTHER: 'Otras',
  },
  en: {
    OBJECTION: 'Objection to processing',
    RESTRICTION: 'Restriction of processing',
    RECTIFICATION: 'Rectification',
    OTHER: 'Other',
  },
};
