// Valors que `scripts/build-native.mjs` injecta amb `ng build --define` (ADR-070). Al build web, a
// `ng serve` i als tests no hi són: per això es llegeixen amb `typeof` (sense ReferenceError).
declare const ER_API_URL: string | undefined;
declare const ER_PUSH_ENABLED: boolean | undefined;
declare const ER_SELFTEST: boolean | undefined;

/** URL absoluta de l'API per a l'app nativa (a la web es fa servir el proxy `/api`). */
export const BUILD_API_URL: string | null =
  typeof ER_API_URL !== 'undefined' && typeof ER_API_URL === 'string' && ER_API_URL.length > 0
    ? ER_API_URL
    : null;

/** Registre per als avisos push (cal Firebase i APNs configurats als projectes nadius, ADR-072). */
export const BUILD_PUSH_ENABLED: boolean =
  typeof ER_PUSH_ENABLED !== 'undefined' && ER_PUSH_ENABLED === true;

/**
 * Versió de prova per a la CI (ADR-080): en arrencar a l'app nativa, comprova el xifratge, el Keychain o
 * Keystore, IndexedDB i els fitxers i ho escriu al registre (`ER_SELFTEST {…}`). Mai a les versions que
 * es publiquen.
 */
export const BUILD_SELFTEST: boolean = typeof ER_SELFTEST !== 'undefined' && ER_SELFTEST === true;
