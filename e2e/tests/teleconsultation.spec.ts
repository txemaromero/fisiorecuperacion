import { expect, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import {
  expectAccessible,
  loginInApp,
  loginProfessional,
  madridInMinutes,
  waitForSplash,
} from './support';

/**
 * Fase 5 · Tele Fisio. Criteri d'acceptació: flux complet REQUESTED → SCHEDULED → COMPLETED i el botó
 * «Unir-se» obre la URL externa. Usuaris del seed: Joan (pacient4) i la seva fisioterapeuta, Laia
 * (fisio3), que només fa servir aquest spec (alta del TOTP).
 */

const MEET = 'https://meet.google.com/abc-defg-hij';

test.describe('Fase 5: tele fisio', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });
  test.slow();
  // Sense reintents: el primer intent dona d'alta el TOTP de Laia i deixa la tele-consulta feta.
  test.describe.configure({ retries: 0 });

  test('the patient asks, the physio confirms, «Unir-se» opens the meeting and the outcome is recorded', async ({
    page,
    browser,
  }) => {
    // La pàgina de Meet no es carrega de debò: n'hi ha prou de veure que s'obre l'enllaç.
    await page.context().route('https://meet.google.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><title>Google Meet</title><p>Reunió de prova</p>',
      }),
    );

    // App: Joan demana una tele-consulta.
    await loginInApp(page, 'pacient4@erehab.test');
    await page.goto(`${URLS.mobile}/tabs/tele-fisio`);
    await expect(page.getByText('No tens cap tele-consulta programada.')).toBeVisible();
    await page.getByLabel('Motiu').fill('Em fa mal el genoll quan baixo escales');
    await page.getByLabel('Franja 1').selectOption({ label: 'Tarda (16–20 h)' });
    await page.getByRole('button', { name: 'Afegir una altra franja' }).click();
    await page.getByLabel('Franja 2').selectOption({ label: 'Matí (9–13 h)' });
    // El dia triat es veu sencer: abans, a dues columnes, quedava tallat («dimecres, 9 de des…»).
    const dayFits = await page.getByLabel('Dia 1').evaluate((select: HTMLSelectElement) => {
      const style = getComputedStyle(select);
      const context = document.createElement('canvas').getContext('2d')!;
      context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      const padding = parseFloat(style.paddingLeft) + parseFloat(style.paddingRight);
      // Uns 24 px per a la fletxa del desplegable.
      const room = select.clientWidth - padding - 24;
      return context.measureText(select.selectedOptions[0]!.text).width <= room;
    });
    expect(dayFits).toBe(true);
    await page.getByRole('button', { name: 'Demanar la tele-consulta' }).click();
    await expect(page.getByText('Petició enviada.', { exact: false })).toBeVisible();
    const request = page.getByRole('article', { name: 'Tele-consulta demanada' });
    await expect(request).toContainText('Pendent de confirmar');
    await expect(request).toContainText('Tarda (16–20 h)');
    await expectAccessible(page, 'la pestanya Tele Fisio');

    // Backoffice: Laia la veu a «Tele-consultes» i la confirma per d'aquí a 5 minuts amb Meet.
    const bo = await loginProfessional(browser, 'fisio3@erehab.test');
    const nav = bo.getByRole('link', { name: /Tele-consultes/ });
    await expect(nav).toContainText('1');
    await nav.click();
    await expect(bo.getByRole('heading', { name: 'Tele-consultes', level: 1 })).toBeVisible();
    await expect(bo.getByRole('radio', { name: 'Per confirmar (1)' })).toBeChecked();
    const item = bo.locator('er-tele-item').filter({ hasText: 'Joan Mas' });
    await expect(item).toContainText('Em fa mal el genoll');
    await expect(item).toContainText('Tarda (16–20 h)');
    await expectAccessible(bo, "l'agenda de tele-consultes");

    await item.getByRole('button', { name: 'Confirmar', exact: true }).click();
    const when = madridInMinutes(5);
    await item.getByLabel('Data', { exact: true }).fill(when.date);
    await item.getByLabel('Hora', { exact: true }).fill(when.time);
    await item.getByLabel('Enllaç de la videotrucada').fill('https://zoom.us/j/123');
    await item.getByRole('button', { name: 'Confirmar la tele-consulta' }).click();
    await expect(item.getByText('Cal un enllaç de Google Meet', { exact: false })).toBeVisible();
    await item.getByLabel('Enllaç de la videotrucada').fill(MEET);
    await expectAccessible(bo, 'el formulari per confirmar la tele-consulta');
    await item.getByRole('button', { name: 'Confirmar la tele-consulta' }).click();
    await expect(bo.getByText('Tele-consulta confirmada', { exact: false })).toBeVisible();
    await expect(nav).not.toContainText('1');

    // App: Joan veu la tele-consulta programada i «Unir-se» obre Meet fora de l'app.
    await page.reload();
    await waitForSplash(page);
    const scheduled = page.locator('er-tele-card').filter({ hasText: 'Programada' });
    await expect(scheduled).toContainText('Amb Laia Ferrer');
    await expect(scheduled).toContainText('Google Meet');
    const join = scheduled.getByRole('link', { name: 'Unir-se' });
    await expect(join).toBeVisible();
    const [meeting] = await Promise.all([page.context().waitForEvent('page'), join.click()]);
    await meeting.waitForLoadState();
    expect(meeting.url()).toBe(MEET);
    await expect(meeting.getByText('Reunió de prova')).toBeVisible();
    await meeting.close();
    await expectAccessible(page, 'la tele-consulta programada');

    // Backoffice: Laia registra «Completada» amb notes.
    await bo.getByRole('radio', { name: /Programades/ }).click();
    const programmed = bo.locator('er-tele-item').filter({ hasText: 'Joan Mas' });
    await expect(programmed).toContainText('Programada');
    await expect(programmed.getByRole('link', { name: 'Obrir la videotrucada' })).toHaveAttribute(
      'href',
      MEET,
    );
    await programmed.getByRole('button', { name: 'Registrar el resultat' }).click();
    await programmed.getByRole('radio', { name: 'Completada' }).check();
    await programmed
      .getByLabel("Notes (només per a l'equip)")
      .fill('Exercicis revisats amb el pacient');
    await programmed.getByRole('button', { name: 'Desar el resultat' }).click();
    await expect(bo.getByText('Resultat desat.')).toBeVisible();
    await bo.getByRole('radio', { name: 'Historial' }).click();
    const done = bo.locator('er-tele-item').filter({ hasText: 'Joan Mas' });
    await expect(done).toContainText('Feta');
    await expect(done).toContainText('Exercicis revisats');

    // Fitxa del pacient: la tele-consulta feta i «Proposar una tele-consulta».
    await done.getByRole('link', { name: 'Joan Mas' }).click();
    const section = bo.getByRole('region', { name: 'Tele-consultes' });
    await expect(section).toContainText('Feta');
    await expect(section.getByRole('button', { name: 'Proposar una tele-consulta' })).toBeVisible();
    await expectAccessible(bo, 'la fitxa amb les tele-consultes');

    // App: la tele-consulta passa a l'historial (les notes són només per a l'equip).
    await page.reload();
    await waitForSplash(page);
    const history = page.getByRole('region', { name: 'Historial' });
    await expect(history.locator('er-tele-card')).toContainText('Feta');
    await expect(history).not.toContainText('Exercicis revisats');
    await expect(page.getByText('No tens cap tele-consulta programada.')).toBeVisible();
  });
});
