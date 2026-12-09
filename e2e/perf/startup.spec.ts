import { type Browser, expect, test } from '@playwright/test';
import { PERF_URL } from '../perf.config';

/**
 * Arrencada en menys de 3 s en un dispositiu mitjà (ADR-074). Mòbil mitjà com el de
 * Lighthouse (412×915 i CPU 4 vegades més lenta), primer accés sense sessió i amb la memòria cau buida
 * (un context nou a cada intent). Es mesura `er:ready` (la primera pantalla de debò, sense l'splash;
 * `READY_MARK` a `apps/mobile/src/app/ui/splash.component.ts`) en tres arrencades i se'n pren la mediana.
 *
 * Escenaris (decisió de l'usuari, ADR-074):
 * - **App instal·lada**: el codi és al dispositiu (Capacitor), sense xarxa per carregar-lo.
 * - **Web amb 4G normal**: 9 Mbps de baixada, 1,5 Mbps de pujada i 150 ms de latència.
 * - **Web amb «Slow 4G»** (1,6 Mbps, 750 kbps, 150 ms; el perfil de Lighthouse): només s'informa.
 */

const RUNS = 3;
const BUDGET_MS = 3_000;
const READY_MARK = 'er:ready';

interface Scenario {
  name: string;
  label: string;
  /** Condicions de xarxa per a CDP (bytes per segon), o null sense limitar-la. */
  network: { latency: number; downloadMbps: number; uploadKbps: number } | null;
  /** Si la mediana ha de quedar per sota del pressupost (si no, només s'informa). */
  enforced: boolean;
}

const SCENARIOS: Scenario[] = [
  { name: 'installed app', label: 'app instal·lada', network: null, enforced: true },
  {
    name: 'web on regular 4G',
    label: 'web, 4G (9 Mbps / 1,5 Mbps, 150 ms)',
    network: { latency: 150, downloadMbps: 9, uploadKbps: 1_500 },
    enforced: true,
  },
  {
    name: 'web on Slow 4G (reported only)',
    label: 'web, Slow 4G (1,6 Mbps / 750 kbps, 150 ms)',
    network: { latency: 150, downloadMbps: 1.6, uploadKbps: 750 },
    enforced: false,
  },
];

interface StartupRun {
  run: number;
  /** ms des de l'inici de la navegació. */
  ready: number;
  fcp: number | null;
  lcp: number | null;
  /** kB transferits fins a `er:ready` (comprimits). */
  transferredKb: number;
}

const round = (value: number | null) => (value === null ? null : Math.round(value));

async function coldStart(browser: Browser, scenario: Scenario, run: number): Promise<StartupRun> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.enable');
  if (scenario.network) {
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: scenario.network.latency,
      downloadThroughput: (scenario.network.downloadMbps * 1024 * 1024) / 8,
      uploadThroughput: (scenario.network.uploadKbps * 1024) / 8,
    });
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  // La LCP només es pot llegir amb un observador (des de l'inici de la càrrega).
  await page.addInitScript(() => {
    const w = window as unknown as { __erLcp: number | null };
    w.__erLcp = null;
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) w.__erLcp = entry.startTime;
    }).observe({ type: 'largest-contentful-paint', buffered: true });
  });

  await page.goto(PERF_URL, { waitUntil: 'commit' });
  const ready = await page.waitForFunction(
    (mark) => performance.getEntriesByName(mark, 'mark')[0]?.startTime ?? false,
    READY_MARK,
    { timeout: 30_000, polling: 50 },
  );
  const metrics = await page.evaluate(() => {
    const transfer = [
      ...performance.getEntriesByType('navigation'),
      ...performance.getEntriesByType('resource'),
    ].reduce((sum, entry) => sum + ((entry as PerformanceResourceTiming).transferSize ?? 0), 0);
    return {
      fcp: performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? null,
      lcp: (window as unknown as { __erLcp: number | null }).__erLcp,
      transferredKb: Math.round(transfer / 1024),
      url: location.pathname,
    };
  });
  const readyAt = (await ready.jsonValue()) as number;
  await context.close();
  // Primer accés: l'onboarding (RF-02), la primera pantalla de debò després de l'splash.
  expect(metrics.url).toBe('/benvinguda');
  return {
    run,
    ready: Math.round(readyAt),
    fcp: round(metrics.fcp),
    lcp: round(metrics.lcp),
    transferredKb: metrics.transferredKb,
  };
}

for (const scenario of SCENARIOS) {
  test(`the app starts in under 3 s on a mid-range phone: ${scenario.name}`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const runs: StartupRun[] = [];
    for (let run = 1; run <= RUNS; run++) runs.push(await coldStart(browser, scenario, run));

    const sorted = runs.map((r) => r.ready).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)]!;
    const summary = [
      `Arrencada, ${scenario.label}, CPU ×4, 412×915 — pressupost ${BUDGET_MS} ms${
        scenario.enforced ? '' : ' (només informatiu)'
      }:`,
      ...runs.map(
        (r) =>
          `  #${r.run}: er:ready ${r.ready} ms · FCP ${r.fcp ?? '—'} ms · LCP ${r.lcp ?? '—'} ms · ${r.transferredKb} kB`,
      ),
      `  mediana er:ready: ${median} ms`,
    ].join('\n');
    // A la sortida de la CI (i a l'informe): les xifres de cada arrencada.
    process.stdout.write(`${summary}\n`);
    test.info().annotations.push({ type: 'startup', description: summary });

    if (scenario.enforced) expect(median, summary).toBeLessThan(BUDGET_MS);
  });
}
