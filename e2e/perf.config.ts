import { defineConfig } from '@playwright/test';

/** On serveix el build de producció de l'app el servidor estàtic de la prova (`perf/serve.mjs`). */
export const PERF_URL = 'http://localhost:8200';

/**
 * Rendiment de l'arrencada de l'app (menys de 3 s en un dispositiu mitjà). Build de
 * producció servit amb gzip, sense API, i un mòbil mitjà emulat com el de Lighthouse (vegeu
 * `perf/startup.spec.ts`). Una sola execució alhora: les mesures no han de competir per la CPU.
 */
export default defineConfig({
  testDir: './perf',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    browserName: 'chromium',
    locale: 'ca-ES',
    timezoneId: 'Europe/Madrid',
    viewport: { width: 412, height: 915 },
    deviceScaleFactor: 1.75,
    isMobile: true,
    hasTouch: true,
  },
  webServer: {
    command:
      'pnpm --filter @e-rehab/mobile build && node e2e/perf/serve.mjs apps/mobile/dist/mobile/browser 8200',
    cwd: '..',
    url: PERF_URL,
    // Sempre un build nou: la mesura ha de ser la del codi actual.
    reuseExistingServer: false,
    timeout: 300_000,
  },
});
