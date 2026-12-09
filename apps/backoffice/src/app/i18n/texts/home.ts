import { defineTexts } from '../define';

/** Textos de l'àrea `home` del backoffice (ADR-059): estat de l'API (pàgina d'inici de sessió). */
export const home = defineTexts({
  ca: {
    apiStatus: {
      /** Seguit de l'estat. */
      label: "Estat de l'API:",
      checking: "Comprovant l'API",
      unavailable: 'No disponible',
      ok: 'OK · versió {{version}}',
    },
  },
  es: {
    apiStatus: {
      label: 'Estado de la API:',
      checking: 'Comprobando la API',
      unavailable: 'No disponible',
      ok: 'OK · versión {{version}}',
    },
  },
  en: {
    apiStatus: {
      label: 'API status:',
      checking: 'Checking the API',
      unavailable: 'Unavailable',
      ok: 'OK · version {{version}}',
    },
  },
});
