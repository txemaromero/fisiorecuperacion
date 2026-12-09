import { expect, test } from '@playwright/test';
import ICAL from 'ical.js';
import { readFile } from 'node:fs/promises';
import { URLS } from '../playwright.config';
import { expectAccessible, loginInApp, loginProfessional, madridDate } from './support';

/**
 * Fase 3 · plans, calendari i feedback. Criteri d'acceptació: un pacient fa una sessió, la valora amb
 * un 3/10 i el fisioterapeuta veu l'alerta; el calendari reflecteix els estats; l'ICS s'importa sense
 * errors. Usuaris del seed (dates relatives al dia del seed): Nil i fisio2 per al flux complet (cap
 * altre test els fa servir), Anna per al calendari i Pau per al qüestionari final.
 */

test.describe('Fase 3: plans, calendari i feedback', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });
  // Fluxos llargs (app + backoffice): a la CI els dev-servers van més lents que en local.
  test.slow();
  // Sense reintents: el primer intent ja fa la sessió de Nil, la valora i dona d'alta el TOTP de
  // fisio2, de manera que un reintent no podria passar i amagaria l'error real.
  test.describe.configure({ retries: 0 });

  test('the patient does a session, rates it 3/10 and the physio sees and resolves the alert', async ({
    page,
    browser,
  }) => {
    await loginInApp(page, 'pacient3@erehab.test');
    const today = page.getByTestId('today');
    await expect(today).toContainText('17:30');
    await expect(today).toContainText('Esquinç de turmell (Fase 1)');
    await expect(page.getByText('El teu progrés')).toBeVisible();
    await expectAccessible(page, "l'inici amb la sessió d'avui");

    await today.getByRole('link', { name: 'Començar sessió' }).click();
    await expect(page).toHaveURL(/\/sessio\/[0-9a-f-]+$/);
    await expect(page.getByTestId('exercise-title')).toBeVisible();
    await expectAccessible(page, 'la sessió del pla');
    await page.getByRole('button', { name: 'Marcar com a fet' }).click();
    await expect(page.getByRole('button', { name: 'Fet ✓' })).toBeVisible();
    await page.getByRole('button', { name: 'Finalitzar sessió' }).click();

    await expect(page).toHaveURL(/\/valoracio$/);
    await expect(page.getByRole('heading', { name: "Explica'ns com ha anat" })).toBeVisible();
    await expect(page.getByRole('button', { name: 'OK' })).toBeDisabled();
    await page.getByLabel('Com valores la sessió?').fill('3');
    await page
      .getByLabel(/Vols afegir-hi alguna cosa/)
      .fill('Em fa mal el turmell en baixar escales');
    await expectAccessible(page, 'la valoració');
    await page.getByRole('button', { name: 'OK' }).click();
    await expect(page.getByText(/fisioterapeuta ho revisarà/)).toBeVisible();
    await expect(page).toHaveURL(/\/tabs\/inici$/);
    await expect(today).toContainText('Feta');

    // Backoffice: el fisioterapeuta assignat veu l'alerta i la resol.
    const bo = await loginProfessional(browser, 'fisio2@erehab.test');
    await bo.getByRole('link', { name: 'Alertes' }).click();
    const alert = bo.locator('[data-alert-type="LOW_RATING"]').filter({ hasText: 'Nil Soler' });
    await expect(alert).toContainText('Valoració baixa');
    await expect(alert).toContainText('valoració 3/10');
    await expect(alert).toContainText('Em fa mal el turmell en baixar escales');
    await expectAccessible(bo, 'les alertes');

    // Amb el teclat: l'etiqueta flotant de Material tapa el centre del desplegable (i amb les fonts
    // de Linux de la CI, el clic hi queda interceptat).
    await alert.getByRole('combobox', { name: 'Acció feta' }).focus();
    await bo.keyboard.press('Enter');
    await bo.getByRole('option', { name: 'Trucada' }).click();
    await alert.getByLabel('Nota (opcional)').fill('Trucada: baixem la càrrega una setmana');
    await alert.getByRole('button', { name: 'Marcar com a resolta' }).click();
    await expect(bo.getByText('Alerta resolta.')).toBeVisible();
    await expect(alert).toHaveCount(0);
    await bo.getByText('Resoltes', { exact: true }).click();
    await expect(
      bo.locator('[data-alert-type="LOW_RATING"]').filter({ hasText: 'Nil Soler' }),
    ).toContainText('Trucada');

    // El pla al backoffice: la valoració és a la taula de feedback.
    await bo.getByRole('link', { name: 'Nil Soler' }).first().click();
    await bo.getByRole('link', { name: /Esquinç de turmell/ }).click();
    await expect(bo.getByRole('heading', { name: /Pla de tractament de Nil Soler/ })).toBeVisible();
    await expect(bo.getByRole('table')).toContainText('3/10');
    await expect(bo.getByRole('img', { name: /: 3 de 10/ })).toHaveCount(1);
    await expectAccessible(bo, 'el pla al backoffice');
    await bo.context().close();
  });

  test('the calendar shows done, missed and pending sessions and exports a valid ICS', async ({
    page,
    request,
  }) => {
    await loginInApp(page, 'pacient1@erehab.test');
    await page.goto(`${URLS.mobile}/tabs/calendari`);
    await expect(page.locator('er-calendar')).toBeVisible();
    await expect(page.getByText(/Fase actual:/)).toContainText('pròtesi de genoll (Fase 1)');

    /** Comprova l'etiqueta d'un dia (si és del mes anterior, hi va i torna). */
    const expectDay = async (date: string, label: RegExp) => {
      const otherMonth = date.slice(0, 7) !== madridDate().slice(0, 7);
      if (otherMonth) await page.getByRole('button', { name: 'Mes anterior' }).click();
      await expect(page.locator(`er-calendar [data-date="${date}"]`)).toHaveAttribute(
        'aria-label',
        label,
      );
      if (otherMonth) await page.getByRole('button', { name: 'Mes següent' }).click();
    };
    // Seed d'Anna: avui pendent, ahir feta i fa 4 dies perduda.
    await expectDay(madridDate(), /avui, 1 sessió: 1 pendent/);
    await expectDay(madridDate(-1), /1 sessió: 1 feta/);
    await expectDay(madridDate(-4), /1 sessió: 1 perduda/);
    await expectAccessible(page, 'el calendari');

    // Avui: la sessió es pot començar des de la llista del dia.
    await page.locator(`er-calendar [data-date="${madridDate()}"]`).click();
    const list = page.locator('.day .item');
    await expect(list).toHaveCount(1);
    await expect(list.first()).toContainText('18:00');
    await expect(list.first()).toContainText('Pendent');
    await expect(list.first().getByRole('link', { name: 'Començar' })).toBeVisible();

    // Fitxer .ics: es descarrega i ical.js el llegeix sense errors.
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Descarregar el fitxer .ics' }).click();
    const file = await (await download).path();
    const calendar = new ICAL.Component(ICAL.parse(await readFile(file, 'utf8')));
    const events = calendar.getAllSubcomponents('vevent').map((e) => new ICAL.Event(e));
    expect(events.length).toBeGreaterThan(20);
    expect(events.every((e) => e.summary.startsWith('Fisiorecuperación · '))).toBe(true);

    // Subscripció: l'enllaç personal serveix el mateix calendari fins que es desactiva.
    await page.getByRole('button', { name: "Subscriure-m'hi" }).click();
    const url = await page.getByLabel(/Enllaç de subscripció/).inputValue();
    expect(url).toMatch(/\/calendar\/feed\/[A-Za-z0-9_-]{43}\.ics$/);
    const feed = await request.get(url);
    expect(feed.ok()).toBe(true);
    expect(
      new ICAL.Component(ICAL.parse(await feed.text())).getAllSubcomponents('vevent'),
    ).toHaveLength(events.length);
    await page.getByRole('button', { name: 'Desactivar la subscripció' }).click();
    await expect(page.getByText("S'ha desactivat la subscripció.")).toBeVisible();
    expect((await request.get(url)).status()).toBe(404);

    // Personalització: mida gran.
    await page.getByRole('button', { name: 'Gran' }).click();
    await expect(page.locator('er-calendar .calendar')).toHaveClass(/large/);
  });

  test('the patient answers the final questionnaire', async ({ page }) => {
    await loginInApp(page, 'pacient2@erehab.test');
    await page.getByRole('link', { name: 'Respondre el qüestionari' }).click();
    await expect(page).toHaveURL(/\/questionari\/[0-9a-f-]+$/);
    await expect(page.getByRole('heading', { name: 'Com ha anat el tractament?' })).toBeVisible();

    await page.getByRole('button', { name: 'Enviar' }).click();
    await expect(page.getByRole('alert')).toContainText('Falten respostes');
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
      .getByRole('button', { name: 'Sí' })
      .click();
    await page.getByLabel(/Què milloraries/).fill("Més vídeos de l'esquena");
    await expectAccessible(page, 'el qüestionari final');
    await page.getByRole('button', { name: 'Enviar' }).click();
    await expect(page.getByRole('heading', { name: 'Gràcies!' })).toBeVisible();

    await page.getByRole('link', { name: "Tornar a l'inici" }).click();
    await expect(page.getByRole('link', { name: 'Respondre el qüestionari' })).toHaveCount(0);
  });
});
