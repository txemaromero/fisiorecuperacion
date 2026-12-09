import { expect, type Page, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import { expectAccessible, loginInApp, loginProfessional } from './support';

/**
 * Fase 4 · xat. Criteri d'acceptació: xat en temps real entre l'app i el backoffice; fora d'horari
 * apareix la resposta automàtica (l'alerta de 48 h es prova a l'API amb rellotge simulat). Usuaris del
 * seed: Pau (pacient2) i l'administració, que només fa servir aquest spec (alta del TOTP i horari).
 */

const WEEKDAYS = [
  'Dilluns',
  'Dimarts',
  'Dimecres',
  'Dijous',
  'Divendres',
  'Dissabte',
  'Diumenge',
] as const;

/** L'horari del xat des del backoffice (targeta «Horari del xat», només administració). */
async function setChatHours(
  bo: Page,
  days: readonly string[],
  open: string,
  close: string,
): Promise<void> {
  await bo.goto(`${URLS.backoffice}/xat`);
  const group = bo.getByRole('group', { name: "Dies d'atenció" });
  const toggle = (day: string) => group.getByRole('button', { name: day });
  // Fins que no arriba l'horari desat el formulari està desactivat: un clic d'abans es perdria.
  await expect(toggle('Dilluns')).toBeEnabled();
  for (const day of WEEKDAYS) {
    const wanted = String(days.includes(day));
    if ((await toggle(day).getAttribute('aria-pressed')) !== wanted) await toggle(day).click();
    await expect(toggle(day)).toHaveAttribute('aria-pressed', wanted);
  }
  await bo.getByLabel('Obertura (HH:mm)').fill(open);
  await bo.getByLabel('Tancament (HH:mm, 24:00)').fill(close);
  await bo.getByRole('button', { name: "Desar l'horari" }).click();
  await expect(bo.getByText('Horari desat.')).toBeVisible();
  // El que ha quedat desat, sigui el dia que sigui (abans, els clics perduts només es notaven en cap
  // de setmana, quan l'horari per defecte és tancat).
  await bo.reload();
  await expect(toggle('Dilluns')).toBeEnabled();
  for (const day of WEEKDAYS) {
    await expect(toggle(day)).toHaveAttribute('aria-pressed', String(days.includes(day)));
  }
}

test.describe('Fase 4: xat', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });
  test.slow();
  // Sense reintents: el primer intent dona d'alta el TOTP de l'administració i escriu a la conversa.
  test.describe.configure({ retries: 0 });

  test('real-time chat between the app and the backoffice, and the automatic reply out of hours', async ({
    page,
    browser,
  }) => {
    const bo = await loginProfessional(browser, 'admin@erehab.test');
    await setChatHours(bo, WEEKDAYS, '00:00', '24:00');

    // App: Pau escriu al seu fisioterapeuta.
    await loginInApp(page, 'pacient2@erehab.test');
    await page.goto(`${URLS.mobile}/tabs/xat`);
    await expect(page.getByText(/no és un servei d'urgències/)).toBeVisible();
    await expect(page.getByText(/Parles amb Marta Riera/)).toBeVisible();
    await expect(page.getByText(/fora de l'horari/)).toHaveCount(0);
    await page.getByLabel('Escriu un missatge').fill('Hola, tinc un dubte amb els exercicis');
    await page.getByRole('button', { name: 'Enviar' }).click();
    const mine = page.locator('er-chat-message.mine').filter({ hasText: 'tinc un dubte' });
    await expect(mine).toContainText(/Enviat|Lliurat/);
    await expectAccessible(page, 'el xat de l’app');

    // Backoffice: la conversa apareix sense recarregar, primer de la llista i sense llegir.
    await bo.getByRole('link', { name: 'Xat', exact: false }).first().click();
    const row = bo.getByRole('link', { name: /Pau Vila/ });
    await expect(row).toContainText('1 sense llegir');
    await expect(row).toContainText('En termini');
    await row.click();
    await expect(bo.getByRole('heading', { name: 'Xat amb Pau Vila' })).toBeVisible();
    await expect(bo.getByRole('log', { name: 'Missatges' })).toContainText('tinc un dubte');
    await expectAccessible(bo, 'la conversa al backoffice');

    // En obrir-la, el missatge de Pau passa a «Llegit» a l'app (en temps real).
    await expect(mine).toContainText('Llegit');

    // Resposta i targeta d'exercici: arriben a l'app sense recarregar.
    await bo
      .getByRole('textbox', { name: 'Missatge', exact: true })
      .fill('Bon dia, Pau! Prova aquest exercici abans de la sessió.');
    await bo.getByRole('button', { name: 'Enviar exercici' }).click();
    await bo.getByLabel('Cerca un exercici publicat').fill('talons');
    await bo.getByRole('button', { name: /Enviar «Elevació de talons»/ }).click();
    const card = page.locator('er-chat-message.theirs').filter({ hasText: 'Elevació de talons' });
    await expect(card).toContainText('Bon dia, Pau!');
    await expect(card).toContainText('Administración Fisiorecuperación');
    await card.getByRole('link', { name: /Veure l'exercici/ }).click();
    await expect(page).toHaveURL(/\/exercici\/[0-9a-f-]+$/);
    await expect(page.getByTestId('exercise-title')).toHaveText('Elevació de talons');

    // Fora d'horari: resposta automàtica amb l'horari, el temps de resposta i el 112.
    await setChatHours(bo, [], '08:00', '20:00');
    await page.goto(`${URLS.mobile}/tabs/xat`);
    await expect(page.getByText(/Ara som fora de l'horari d'atenció/)).toBeVisible();
    await page.getByLabel('Escriu un missatge').fill('Hi ha algú?');
    await page.getByRole('button', { name: 'Enviar' }).click();
    const auto = page.locator('er-chat-message.system').last();
    await expect(auto).toContainText('Resposta automàtica');
    await expect(auto).toContainText('112');
    await expect(auto).toContainText('2 dies');
    await bo.context().close();
  });
});
