import { expect, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import { skipOnboarding, waitForSplash } from './support';

test.describe('API', () => {
  test('GET /health responds ok and the database is ready', async ({ request }) => {
    const res = await request.get(`${URLS.api}/health`);
    expect(res.ok()).toBe(true);
    expect(await res.json()).toMatchObject({ status: 'ok', service: 'e-rehab-api' });
    const ready = await request.get(`${URLS.api}/health/ready`);
    expect(await ready.json()).toMatchObject({ info: { database: { status: 'up' } } });
  });
});

test.describe('App de pacient', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

  test('shows the onboarding the first time, with the medical disclaimer', async ({ page }) => {
    await page.goto(URLS.mobile);
    await expect(page).toHaveURL(/\/benvinguda$/);
    await expect(page.getByText('Pas 1 de 3')).toBeVisible();
    await page.getByRole('button', { name: 'Següent' }).click();
    await page.getByRole('button', { name: 'Següent' }).click();
    await expect(page.getByText(/no substitueix l'atenció personalitzada/)).toBeVisible();
    await page.getByRole('button', { name: 'Ara no' }).click();

    await expect(page).toHaveURL(/\/tabs\/inici$/);
    // Ja no torna a sortir.
    await page.goto(URLS.mobile);
    await expect(page).toHaveURL(/\/tabs\/inici$/);
  });

  test('opens the home screen with the brand and the five tabs', async ({ page }) => {
    await skipOnboarding(page);
    await page.goto(URLS.mobile);
    await waitForSplash(page);

    await expect(page).toHaveURL(/\/tabs\/inici$/);
    await expect(page.getByRole('heading', { name: 'Fisiorecuperación' })).toBeVisible();
    await expect(page.getByText('FISIOTERÀPIA ONLINE')).toBeVisible();
    // En mode clar, el text també és blanc sobre el degradat (axe no hi pot calcular el contrast).
    await expect(page.locator('er-home h1')).toHaveCSS('color', 'rgb(255, 255, 255)');

    // El rol "tab" és dins del shadow DOM i l'etiqueta hi arriba per slot: es comprova el nom accessible.
    const labels = ['Exercicis', 'Xat', 'Tele Fisio', 'Calendari', 'Configuració'];
    const tabs = page.getByRole('tablist').getByRole('tab');
    await expect(tabs).toHaveCount(labels.length);
    for (const [index, label] of labels.entries()) {
      await expect(tabs.nth(index)).toHaveAccessibleName(label);
    }
  });

  test('navigates between public tabs and asks to log in for private ones', async ({ page }) => {
    await skipOnboarding(page);
    await page.goto(URLS.mobile);

    await page.getByRole('tab', { name: 'Exercicis' }).click();
    await expect(page).toHaveURL(/\/tabs\/exercicis$/);
    await expect(
      page.locator('ion-title').filter({ hasText: 'Selecciona una zona' }),
    ).toBeVisible();

    await page.getByRole('tab', { name: 'Xat' }).click();
    await expect(page).toHaveURL(/\/login\?redirect=%2Ftabs%2Fxat$/);
    await expect(page.getByRole('button', { name: 'Iniciar sessió' })).toBeVisible();
  });
});

test.describe('Backoffice', () => {
  test('asks to log in and shows the API status through the dev proxy', async ({ page }) => {
    await page.goto(URLS.backoffice);

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('banner')).toContainText('Fisiorecuperación');
    await expect(page.getByTestId('api-status')).toHaveText(/OK · versió \d+\.\d+\.\d+/);
  });
});
