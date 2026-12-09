// ---------------------------------------------------------------------------
// Analítica pròpia i mínima (ADR-073)
// ---------------------------------------------------------------------------

/** Màxim de visites per lot (la app agrupa per dia i pantalla abans d'enviar-les). */
export const ANALYTICS_MAX_VISITS = 100;
/** Màxim de visites d'una pantalla en un dia que s'accepten en un lot. */
export const ANALYTICS_MAX_COUNT = 500;
/** Dies enrere que s'accepten (la app pot haver estat sense connexió). */
export const ANALYTICS_MAX_AGE_DAYS = 7;
/** Conservació de les visites (es purguen cada nit). */
export const ANALYTICS_RETENTION_MONTHS = 12;
export const ANALYTICS_SCREEN_MAX_LENGTH = 80;

/** Visites d'una pantalla en un dia (hora local de Madrid, AAAA-MM-DD). */
export interface ScreenVisitInput {
  /** Plantilla de la ruta, mai la ruta real: `/sessio/:id`, no `/sessio/0190…`. */
  screen: string;
  day: string;
  count: number;
}

export interface AnalyticsBatch {
  visits: ScreenVisitInput[];
}

export interface AnalyticsAccepted {
  /** Visites desades (0 si la persona no ha donat el consentiment ANALYTICS). */
  accepted: number;
}

/** Ús de l'app per al quadre de mètriques (només dades agregades). */
export interface AppUsageMetrics {
  /** Persones amb alguna visita registrada dins del període (amb el consentiment donat). */
  activeUsers: number;
  /** Mitjana de dies amb ús per persona activa. */
  averageActiveDays: number | null;
  /** Pantalles més vistes (com a màxim 10). */
  screens: { screen: string; views: number; users: number }[];
}

const SEGMENT = /^(?:[a-z0-9]+(?:-[a-z0-9]+)*|:[a-zA-Z]+)$/;
const UUID_LIKE = /[0-9a-f]{8}-[0-9a-f]{4}/i;
const LONG_NUMBER = /\d{4,}/;

/**
 * Una plantilla de ruta vàlida i anònima: segments en minúscules o paràmetres (`:id`), sense res que
 * sembli un identificador (UUID o números llargs). El servidor rebutja la resta.
 */
export function isAnonymousScreen(screen: string): boolean {
  if (screen === '/') return true;
  if (screen.length > ANALYTICS_SCREEN_MAX_LENGTH || !screen.startsWith('/')) return false;
  const segments = screen.slice(1).split('/');
  return segments.every(
    (segment) => SEGMENT.test(segment) && !UUID_LIKE.test(segment) && !LONG_NUMBER.test(segment),
  );
}
