import { expect, type Page, test } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { URLS } from '../playwright.config';
import {
  expectAccessible,
  loginInApp,
  registerPatient,
  SEED_PASSWORD,
  uniqueEmail,
  waitForSplash,
} from './support';

/**
 * Fase 7 · perfil i configuració. Criteris d'acceptació: l'exportació genera JSON i PDF amb les dades de
 * l'usuari; la supressió anonimitza (ja no es pot entrar); el canvi d'idioma s'aplica en calent. Un
 * usuari nou registrat en aquest spec (es suprimeix al final) i el tutor del seed, només per llegir.
 */

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(200, 7),
]);

async function downloadText(page: Page, button: string): Promise<Buffer> {
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: button }).click(),
  ]);
  return readFile((await download.path())!);
}

test.describe('Fase 7: perfil i configuració', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });
  test.slow();
  // Sense reintents: el primer intent ja suprimeix el compte.
  test.describe.configure({ retries: 0 });

  test('edits the profile, switches language hot, exports the data and deletes the account', async ({
    page,
  }) => {
    const email = uniqueEmail('marc');
    await registerPatient(page.request, { email, fullName: 'Marc Prova' });
    await loginInApp(page, email);

    // Perfil (RF-12): dades, foto i «Guardar».
    await page.goto(`${URLS.mobile}/perfil`);
    await waitForSplash(page);
    await expect(page.getByTestId('profile-name')).toHaveText('Marc Prova');
    await page.getByLabel('Estatura (cm)').fill('175');
    await page.getByLabel('Pes (kg)').fill('70.5');
    await page.getByLabel('Esport habitual').fill('Ciclisme');
    await page.getByRole('button', { name: 'Guardar' }).click();
    await expect(page.getByText('Perfil desat.')).toBeVisible();
    await page.getByTestId('photo-input').setInputFiles({
      name: 'jo.png',
      mimeType: 'image/png',
      buffer: PNG,
    });
    await expect(page.getByRole('img', { name: 'Foto de perfil de Marc Prova' })).toBeVisible();
    await expectAccessible(page, 'el perfil');

    // Configuració (RF-13): l'idioma canvia en calent, sense recarregar.
    await page.goto(`${URLS.mobile}/tabs/configuracio`);
    await waitForSplash(page);
    await expectAccessible(page, 'la configuració');
    await page.getByRole('radio', { name: 'Castellano' }).check();
    await expect(page.getByRole('tab', { name: 'Ejercicios' })).toBeVisible();
    await expect(page.getByRole('tab', { name: 'Configuración' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Mis derechos (RGPD)' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await page.getByRole('radio', { name: 'English' }).check();
    await expect(page.getByRole('tab', { name: 'Settings' })).toBeVisible();
    await page.getByRole('radio', { name: 'Català' }).check();
    await expect(page.getByRole('tab', { name: 'Configuració' })).toBeVisible();

    // Ajuda i privadesa.
    await page.getByRole('link', { name: 'Ajuda' }).click();
    await expect(page.getByText('Preguntes freqüents')).toBeVisible();
    await expectAccessible(page, "l'ajuda");
    await page.goBack();

    // Els meus drets: JSON i PDF amb les dades, i el consentiment opcional.
    await page.getByRole('link', { name: 'Els meus drets (RGPD)' }).click();
    await expect(page).toHaveURL(/\/configuracio\/drets$/);
    await expectAccessible(page, 'els meus drets');
    const json = JSON.parse((await downloadText(page, 'Descarregar en JSON')).toString('utf8'));
    expect(json.account).toMatchObject({ email, fullName: 'Marc Prova' });
    expect(json.profile).toMatchObject({
      heightCm: 175,
      weightKg: 70.5,
      usualSport: 'Ciclisme',
      photo: true,
    });
    expect(json.consents.map((c: { type: string }) => c.type)).toEqual(
      expect.arrayContaining(['TERMS', 'PRIVACY', 'HEALTH_DATA']),
    );
    const pdf = await downloadText(page, 'Descarregar en PDF');
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');

    const analytics = page.locator('[data-consent="ANALYTICS"]');
    await expect(analytics).toContainText('No acceptat');
    await analytics.getByRole('button', { name: 'Acceptar' }).click();
    await expect(page.getByText('Consentiments desats.')).toBeVisible();
    await expect(analytics).toContainText('Acceptat');

    // Suprimir el compte: amb la contrasenya; després ja no es pot entrar.
    await page.getByRole('button', { name: 'Suprimir el compte' }).click();
    await page.getByLabel('Contrasenya').fill(SEED_PASSWORD);
    await page.getByRole('button', { name: 'Suprimir-lo' }).click();
    await expect(page).toHaveURL(/\/tabs\/inici$/);
    await expect(page.getByText(/Compte suprimit/)).toBeVisible();

    await page.goto(`${URLS.mobile}/login`);
    await page.getByLabel('Email').first().fill(email);
    await page.getByLabel('Contrasenya').first().fill(SEED_PASSWORD);
    await page.getByRole('button', { name: 'Iniciar sessió', exact: true }).click();
    await expect(page.getByRole('alert')).toContainText(
      "L'email o la contrasenya no són correctes",
    );
  });

  test('the guardian sees the minor’s activity and teleconsultations', async ({ page }) => {
    await loginInApp(page, 'tutor@erehab.test');
    await page.goto(`${URLS.mobile}/tabs/configuracio`);
    await waitForSplash(page);
    await page.getByRole('link', { name: 'Els meus menors' }).click();
    await expect(page.getByRole('heading', { name: 'Nil Soler' })).toBeVisible();
    await expectAccessible(page, 'els meus menors');
    await page.getByRole('link', { name: 'Veure Nil Soler' }).click();
    await expect(page.getByRole('heading', { name: 'Activitat' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Tele-consultes' })).toBeVisible();
    await expect(page.getByText(/Esquinç de turmell/).first()).toBeVisible();
    await expectAccessible(page, 'el menor');
  });
});
