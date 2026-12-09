import { defineConfig, devices } from '@playwright/test';

const isCI = !!process.env['CI'];
const repoRoot = '..';

export const URLS = {
  api: 'http://localhost:3000',
  mobile: 'http://localhost:8100',
  backoffice: 'http://localhost:4200',
} as const;

/**
 * Playwright arrenca l'API (compilada, amb la seva BD: la de la CI o una de PostgreSQL embegut) i els dos
 * dev-servers d'Angular; en local reaprofita els dev-servers que ja estiguin en marxa amb `pnpm dev`
 * (l'API no: si el port 3000 és ocupat, cal aturar-la).
 */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: isCI,
  retries: isCI ? 2 : 0,
  workers: isCI ? 2 : undefined,
  reporter: isCI ? [['github'], ['html', { open: 'never' }]] : [['list']],
  use: {
    trace: 'on-first-retry',
    locale: 'ca-ES',
    timezoneId: 'Europe/Madrid',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: 'pnpm --filter @e-rehab/api build && pnpm --filter @e-rehab/api e2e:server',
      cwd: repoRoot,
      url: `${URLS.api}/health`,
      // Sempre una API pròpia (BD nova amb el seed i bústia en memòria): cal aturar la de `pnpm dev`.
      reuseExistingServer: false,
      timeout: 180_000,
    },
    {
      // Sense recàrrega en viu: en tornar la xarxa (spec offline), el client de Vite recarregaria la pàgina.
      command: 'pnpm --filter @e-rehab/mobile dev --live-reload=false',
      cwd: repoRoot,
      url: URLS.mobile,
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
    {
      command: 'pnpm --filter @e-rehab/backoffice dev',
      cwd: repoRoot,
      url: URLS.backoffice,
      reuseExistingServer: !isCI,
      timeout: 180_000,
    },
  ],
});
