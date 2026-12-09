// IndexedDB en memòria per als tests (jsdom no en té): les dades sense connexió (ADR-045).
import 'fake-indexeddb/auto';

// jsdom no implementa matchMedia, que Ionic fa servir per detectar la plataforma.
if (!window.matchMedia) {
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as MediaQueryList;
}
