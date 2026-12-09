import { expect, type Page, type Request, test } from '@playwright/test';
import { loginInApp, madridDate, registerPatient, uniqueEmail } from './support';

/**
 * Fase 9 · analítica pròpia (ADR-073). Sense el consentiment `ANALYTICS` la app no envia res; amb el
 * consentiment, el lot s'envia en passar a segon pla i només porta plantilles de ruta (`/sessio/:id`),
 * mai identificadors ni valors de la URL. Un pacient nou (cap professional).
 */

interface ScreenVisit {
  screen: string;
  day: string;
  count: number;
}

const isAnalytics = (request: Request) =>
  request.method() === 'POST' && new URL(request.url()).pathname === '/api/me/analytics';

/** La app passa a segon pla i torna (el comptador envia el lot en `visibilitychange` → hidden). */
async function sendToBackground(page: Page): Promise<void> {
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
    // Torna a primer pla (la propietat del prototip torna a valer).
    delete (document as { visibilityState?: DocumentVisibilityState }).visibilityState;
    document.dispatchEvent(new Event('visibilitychange'));
  });
}

/**
 * Del mapa corporal al genoll i a un tractament (rutes amb un slug i un id) i enrere fins al mapa: la
 * pestanya recorda la darrera pantalla i el recorregut següent ha de tornar a començar pel mapa.
 */
async function browseCatalog(page: Page): Promise<void> {
  await page.getByRole('tab', { name: 'Exercicis' }).click();
  await expect(page).toHaveURL(/\/tabs\/exercicis$/);
  await page.getByRole('button', { name: 'Genoll' }).click();
  await expect(page).toHaveURL(/\/tabs\/exercicis\/zona\/genoll$/);
  await page.getByRole('link', { name: /pròtesi de genoll \(Fase 1\)/ }).click();
  await expect(page).toHaveURL(/\/tabs\/exercicis\/tractament\/[0-9a-f-]+$/);
  await expect(page.getByTestId('exercise-title')).toBeVisible();
  // Ionic conserva les pantalles anteriors: la fletxa de cada pantalla.
  const back = (screen: string) => page.locator(screen).getByRole('button', { name: 'Enrere' });
  await back('er-session').click();
  await expect(page).toHaveURL(/\/tabs\/exercicis\/zona\/genoll$/);
  await back('er-treatments').click();
  await expect(page).toHaveURL(/\/tabs\/exercicis$/);
}

test.describe('Fase 9: analítica pròpia amb consentiment', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

  test('sends nothing without the ANALYTICS consent and, once granted, only route templates', async ({
    page,
    request,
  }) => {
    const email = uniqueEmail('teo');
    await registerPatient(request, { fullName: 'Teo Puig', email });
    const sent: Request[] = [];
    page.on('request', (r) => {
      if (isAnalytics(r)) sent.push(r);
    });

    // Sense consentiment: el comptador llegeix els consentiments, però no compta ni envia res.
    const consentsRead = page.waitForResponse(
      (r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/me/consents',
    );
    await loginInApp(page, email);
    await consentsRead;
    await browseCatalog(page);
    await sendToBackground(page);
    await page.waitForTimeout(1_000);
    expect(sent, 'cap lot sense el consentiment ANALYTICS').toHaveLength(0);
    expect(await page.evaluate(() => localStorage.getItem('er.analytics.pending'))).toBeNull();

    // Es dona el consentiment a «Els meus drets» (sense recarregar la app).
    await page.getByRole('tab', { name: 'Configuració' }).click();
    await page.getByRole('link', { name: 'Els meus drets (RGPD)' }).click();
    const analytics = page.locator('[data-consent="ANALYTICS"]');
    await expect(analytics).toContainText('No acceptat');
    await analytics.getByRole('button', { name: 'Acceptar' }).click();
    await expect(analytics).toContainText('Acceptat');
    // Encara no hi ha cap visita comptada: no s'envia cap lot buit.
    expect(sent).toHaveLength(0);

    // Amb consentiment: es compten les pantalles i el lot s'envia en passar a segon pla.
    await page.locator('er-settings-rights').getByRole('button', { name: 'Enrere' }).click();
    await expect(page).toHaveURL(/\/tabs\/configuracio$/);
    await browseCatalog(page);
    const [batch] = await Promise.all([page.waitForRequest(isAnalytics), sendToBackground(page)]);
    const response = await batch.response();
    expect(response?.status()).toBe(202);
    expect(((await response!.json()) as { accepted: number }).accepted).toBeGreaterThan(0);

    const { visits } = batch.postDataJSON() as { visits: ScreenVisit[] };
    const screens = visits.map((v) => v.screen);
    expect(screens).toEqual(
      expect.arrayContaining([
        '/tabs/exercicis',
        '/tabs/exercicis/zona/:slug',
        '/tabs/exercicis/tractament/:id',
      ]),
    );
    for (const visit of visits) {
      // Plantilles: segments literals o `:paràmetre`, sense ids, slugs reals ni paràmetres de consulta.
      expect(visit.screen).toMatch(/^\/[a-z-]+(\/([a-z-]+|:[a-zA-Z]+))*$/);
      expect(visit.screen).not.toMatch(/[0-9a-f]{8}-|genoll|\?/);
      expect(visit.day).toBe(madridDate());
      expect(visit.count).toBeGreaterThanOrEqual(1);
    }
    // Enviades: ja no queden visites pendents al dispositiu.
    await expect
      .poll(() =>
        page.evaluate(
          () =>
            (
              JSON.parse(localStorage.getItem('er.analytics.pending') ?? '{"visits":[]}') as {
                visits: unknown[];
              }
            ).visits.length,
        ),
      )
      .toBe(0);
  });
});
