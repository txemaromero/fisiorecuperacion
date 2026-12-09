import { expect, type Page, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import { expectAccessible, loginInApp, loginProfessional, waitForSplash } from './support';

/**
 * Fase 6 · notificacions i sense connexió. Criteri d'acceptació: amb la xarxa tallada es fa una sessió i
 * s'envia la valoració; en recuperar la connexió tot queda sincronitzat sense duplicats. Per provar-ho
 * de debò, la primera resposta de `/sync` es perd (el servidor l'aplica, però la app no la rep i la
 * torna a enviar). Usuaris del seed que cap altre test fa servir: Clara (pacient5) i Pere (fisio4).
 */

interface SyncCall {
  statuses: string[];
  delivered: boolean;
}

/** PNG d'1×1: l'API en comprova el tipus real. */
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);

/** L'indicador de connexió d'una pantalla (Ionic conserva les anteriors amagades). */
const banner = (page: Page, screen: 'er-home' | 'er-plan-session') =>
  page.locator(screen).getByTestId('network-banner');

test.describe('Fase 6: notificacions i sense connexió', () => {
  test.use({
    viewport: { width: 412, height: 915 },
    hasTouch: true,
    permissions: ['notifications'],
  });
  test.slow();
  // Sense reintents: el primer intent ja fa la sessió d'avui de Clara i dona d'alta el TOTP de Pere.
  test.describe.configure({ retries: 0 });

  test('a session and its rating done offline are synced once when the network is back', async ({
    page,
    context,
    browser,
  }) => {
    await loginInApp(page, 'pacient5@erehab.test');

    // Recordatoris: la campaneta del calendari demana el permís (concedit) i els activa.
    await page.goto(`${URLS.mobile}/tabs/calendari`);
    await waitForSplash(page);
    await page.getByRole('button', { name: 'Activa les notificacions' }).click();
    await expect(
      page.getByText(/Notificacions activades: t'avisarem 15 minuts abans/),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Notificacions activades' })).toBeVisible();
    const reminders = page.getByRole('switch', {
      name: 'Recordatoris de les sessions i les tele-consultes',
    });
    await expect(reminders).toBeChecked();
    await page.getByRole('radio', { name: '30 minuts abans' }).check();
    await expect(page.getByRole('radio', { name: '30 minuts abans' })).toBeChecked();
    await expect(page.getByRole('radio', { name: 'Campana' })).toBeVisible();
    await expectAccessible(page, 'les notificacions del calendari');

    // Inici: la sessió d'avui i la descàrrega dels vídeos del pla.
    await page.goto(`${URLS.mobile}/tabs/inici`);
    await waitForSplash(page);
    const today = page.getByTestId('today');
    await expect(today).toContainText('19:00');
    await expect(today).toContainText('Tendinopatia del manegot dels rotadors');
    const download = page.getByTestId('offline-download');
    await expect(download).toContainText('1 vídeo');
    await download.getByRole('button', { name: 'Descarregar els vídeos' }).click();
    await expect(download).toContainText('Vídeos descarregats');
    await expectAccessible(page, 'la descàrrega dels vídeos');

    // Es talla la xarxa.
    await context.setOffline(true);
    await expect(banner(page, 'er-home')).toContainText('Sense connexió');
    await expectAccessible(page, "l'inici sense connexió");

    await today.getByRole('link', { name: 'Començar sessió' }).click();
    await expect(page).toHaveURL(/\/sessio\/[0-9a-f-]+$/);
    await expect(page.getByTestId('exercise-title')).toBeVisible();
    // El vídeo surt de la còpia del dispositiu.
    const video = page.locator('er-video-player video').filter({ visible: true });
    await expect(video).toHaveAttribute('data-source', 'device');
    await expect(video).toHaveAttribute('src', /^blob:/);
    // Els subtítols també (ADR-083): sense xarxa, només poden sortir de la còpia del dispositiu.
    await expect(video.locator('track[srclang="ca"]')).toHaveAttribute('src', /^blob:/);
    await expect
      .poll(() =>
        video.evaluate(
          (el: HTMLVideoElement) =>
            Array.from(el.textTracks).find((t) => t.language === 'ca')?.mode,
        ),
      )
      .toBe('showing');
    await expect(banner(page, 'er-plan-session')).toContainText('Sense connexió');
    await expectAccessible(page, 'la sessió sense connexió');

    await page.getByRole('button', { name: 'Marcar com a fet' }).click();
    await page.getByRole('button', { name: 'Finalitzar sessió' }).click();
    await expect(page.getByText(/Sessió desada sense connexió/)).toBeVisible();
    await expect(page).toHaveURL(/\/valoracio$/);
    // Una foto sense connexió (ADR-087): es desa al dispositiu i s'enviarà després de la valoració.
    await page
      .locator('er-feedback input[type="file"]')
      .setInputFiles({ name: 'espatlla.png', mimeType: 'image/png', buffer: PNG });
    await expect(
      page.locator('er-feedback').getByText('espatlla.png', { exact: true }),
    ).toBeVisible();
    await expect(page.getByText(/S'enviaran després de la valoració/)).toBeVisible();
    await page.getByLabel('Com valores la sessió?').fill('3');
    await page.getByLabel(/Vols afegir-hi alguna cosa/).fill('Em fa mal en aixecar el braç');
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByText(/Valoració desada sense connexió/)).toBeVisible();
    await expect(page).toHaveURL(/\/tabs\/inici$/);
    await expect(today).toContainText("Feta · pendent d'enviar");
    await expect(banner(page, 'er-home')).toContainText("3 canvis pendents d'enviar");

    // La primera resposta de /sync es perd: el servidor l'aplica, però la app no la rep.
    const calls: SyncCall[] = [];
    await page.route('**/api/sync', async (route) => {
      const response = await route.fetch();
      const body = (await response.json()) as { results: { status: string }[] };
      const delivered = calls.length > 0;
      calls.push({ statuses: body.results.map((r) => r.status), delivered });
      if (delivered) await route.fulfill({ response });
      else await route.abort('internetdisconnected');
    });

    await context.setOffline(false);
    await expect(banner(page, 'er-home')).toHaveCount(0, { timeout: 30_000 });
    await expect(today).not.toContainText("pendent d'enviar");
    await expect(today).toContainText('Feta');
    // La sessió i la valoració (la primera resposta es perd i es reenvien); després, ja pujada la foto,
    // l'operació que l'afegeix a la valoració.
    expect(calls.map((c) => c.statuses)).toEqual([
      ['APPLIED', 'APPLIED'],
      ['DUPLICATE', 'DUPLICATE'],
      ['APPLIED'],
    ]);

    // Backoffice: una sola alerta i una sola valoració.
    const bo = await loginProfessional(browser, 'fisio4@erehab.test');
    await bo.getByRole('link', { name: 'Alertes' }).click();
    const alert = bo.locator('[data-alert-type="LOW_RATING"]').filter({ hasText: 'Clara Vidal' });
    await expect(alert).toHaveCount(1);
    await expect(alert).toContainText('valoració 3/10');
    await expect(alert).toContainText('Em fa mal en aixecar el braç');
    await expect(alert).toContainText('1 adjunt');
    await bo.getByRole('link', { name: 'Clara Vidal' }).first().click();
    await bo.getByRole('link', { name: /Tendinopatia del manegot dels rotadors/ }).click();
    await expect(
      bo.getByRole('heading', { name: /Pla de tractament de Clara Vidal/ }),
    ).toBeVisible();
    await expect(bo.getByRole('img', { name: /: 3 de 10/ })).toHaveCount(1);
    await expect(bo.getByRole('link', { name: /^Foto 1 del / })).toHaveCount(1);

    // Qüestionari final sense connexió (ADR-086): el fisio acaba l'única fase i es demana.
    await bo.getByRole('button', { name: 'Acabar la darrera fase' }).click();
    await expect(bo.getByText('Fase acabada')).toBeVisible();
    await expect(bo.getByText("El pacient encara no l'ha respost.")).toBeVisible();

    // App: amb connexió es renova el paquet, que ja porta les preguntes. Després, sense xarxa.
    const refreshed = page.waitForResponse((r) => r.url().endsWith('/api/me/offline') && r.ok());
    await page.goto(`${URLS.mobile}/tabs/inici`);
    await waitForSplash(page);
    await refreshed;
    const home = page.locator('er-home');
    const answerLink = home.getByRole('link', { name: 'Respondre el qüestionari' });
    await expect(answerLink).toBeVisible();
    await context.setOffline(true);
    await expect(banner(page, 'er-home')).toContainText('Sense connexió');
    await answerLink.click();
    await expect(page.getByRole('heading', { name: 'Com ha anat el tractament?' })).toBeVisible();
    await page.getByLabel(/Quant dolor tens ara/).fill('2');
    await page.getByLabel(/activitats del dia a dia/).fill('3');
    await page.getByLabel(/Quant has millorat/).fill('8');
    await page.getByLabel(/satisfacció amb Fisiorecuperación/).fill('9');
    await page
      .getByRole('group', { name: /visites presencials/ })
      .getByRole('button', { name: 'No' })
      .click();
    await page
      .getByRole('group', { name: /altres llocs/ })
      .getByRole('button', { name: 'No' })
      .click();
    await expectAccessible(page, 'el qüestionari final sense connexió');
    await page.getByRole('button', { name: 'Enviar' }).click();
    await expect(page.getByText(/Respostes desades sense connexió/)).toBeVisible();
    await page.getByRole('link', { name: "Tornar a l'inici" }).click();
    await expect(page).toHaveURL(/\/tabs\/inici$/);
    // Ja no es demana: la resposta és a la cua.
    await expect(answerLink).toHaveCount(0);
    await expect(banner(page, 'er-home')).toContainText("1 canvi pendent d'enviar");

    // Torna la xarxa: s'envia una sola vegada i el fisio veu les respostes.
    const sent = calls.length;
    await context.setOffline(false);
    await expect(banner(page, 'er-home')).toHaveCount(0, { timeout: 30_000 });
    expect(calls.slice(sent).map((c) => c.statuses)).toEqual([['APPLIED']]);
    await bo.reload();
    await expect(bo.getByRole('region', { name: 'Qüestionari final' })).toContainText('Respost el');
    await bo.context().close();
  });
});
