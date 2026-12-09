import { expect, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import {
  acceptRequiredConsents,
  confirmEmailInApp,
  fillIon,
  fillRegistration,
  skipOnboarding,
  submitAppLogin,
  submitProfessionalLogin,
  tokenFromMailbox,
  totpCode,
  uniqueEmail,
  yearsAgo,
} from './support';

const PASSWORD = 'una-contrasenya-de-prova';

test.describe('App de pacient: registre i inici de sessió', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await skipOnboarding(page);
  });

  test('registers, confirms the email and logs in', async ({ page, request }) => {
    const email = uniqueEmail('anna');
    await fillRegistration(page, { fullName: 'Anna Prova', email, password: PASSWORD });
    await expect(page.getByTestId('minor-notice')).toHaveCount(0);
    await page.getByRole('button', { name: 'Continuar' }).click();

    // Casella sense marcar per defecte: no es pot crear el compte sense els quatre obligatoris.
    const create = page.getByRole('button', { name: 'Crear el compte' });
    await expect(create).toBeDisabled();
    await acceptRequiredConsents(page);
    await expect(create).toBeEnabled();
    await create.click();
    await expect(page.getByRole('heading', { name: 'Revisa el teu correu' })).toBeVisible();

    // Abans de confirmar el correu no es pot entrar.
    await submitAppLogin(page, email, PASSWORD);
    await expect(page.getByRole('alert')).toContainText('Encara no has confirmat el correu');

    await confirmEmailInApp(page, request, email);

    await submitAppLogin(page, email, PASSWORD);
    await expect(page).toHaveURL(/\/tabs\/inici$/);
    await expect(page.getByText('Hola, Anna Prova')).toBeVisible();

    // Amb sessió, les pestanyes privades ja s'obren.
    await page.getByRole('tab', { name: 'Xat' }).click();
    await expect(page).toHaveURL(/\/tabs\/xat$/);

    await page.goto(`${URLS.mobile}/perfil`);
    await expect(page.getByTestId('profile-name')).toHaveText('Anna Prova');
    await page.getByRole('button', { name: 'Tancar la sessió' }).click();
    await expect(page).toHaveURL(/\/tabs\/inici$/);
  });

  test('blocks a minor until the guardian authorises the account', async ({ page, request }) => {
    const minor = uniqueEmail('nil');
    const guardian = uniqueEmail('mare');
    await fillRegistration(page, {
      fullName: 'Nil Prova',
      email: minor,
      password: PASSWORD,
      birthDate: yearsAgo(14, '06-01'),
    });
    await expect(page.getByTestId('minor-notice')).toBeVisible();
    await fillIon(page, 'Email de la mare, el pare o el tutor', guardian);
    await page.getByRole('button', { name: 'Continuar' }).click();

    await expect(page.getByText(`Enviarem un correu a ${guardian}`)).toBeVisible();
    await page.getByRole('button', { name: 'Crear el compte' }).click();
    await expect(page.getByText('El teu tutor també rebrà un correu')).toBeVisible();

    await confirmEmailInApp(page, request, minor);

    await submitAppLogin(page, minor, PASSWORD);
    await expect(page.getByRole('alert')).toContainText(
      'pendent que la teva mare, el teu pare o el teu tutor',
    );

    // El tutor obre la invitació, crea el compte i accepta en nom del menor.
    const invitation = await tokenFromMailbox(request, guardian, '/tutor');
    await page.goto(`${URLS.mobile}/tutor?token=${invitation}`);
    await expect(page.getByText('Nil Prova', { exact: false }).first()).toBeVisible();
    await fillIon(page, 'El teu nom i cognoms', 'Marta Prova');
    await fillIon(page, 'Contrasenya', PASSWORD);
    await acceptRequiredConsents(page);
    await page.getByRole('button', { name: 'Autoritzar i acceptar' }).click();
    await expect(page.getByText('Nil Prova ja pot iniciar sessió')).toBeVisible();

    // El tutor ha quedat amb la sessió oberta: es tanca i entra el menor.
    await page.goto(`${URLS.mobile}/perfil`);
    await page.getByRole('button', { name: 'Tancar la sessió' }).click();
    await submitAppLogin(page, minor, PASSWORD);
    await expect(page.getByText('Hola, Nil Prova')).toBeVisible();
  });
});

test.describe('Backoffice: professionals', () => {
  // Sense reintents: el primer intent ja dona d'alta el TOTP de fisio1 i un reintent no podria passar.
  test.describe.configure({ retries: 0 });

  test('a physio enrols TOTP and only sees the assigned patients', async ({ page }) => {
    await submitProfessionalLogin(page, 'fisio1@erehab.test');

    await expect(page.getByRole('heading', { name: 'Activa el segon factor' })).toBeVisible();
    await expect(page.getByRole('img', { name: /Codi QR/ })).toBeVisible();
    const secret = (await page.getByTestId('totp-secret').textContent())!.replace(/\s/g, '');
    await page.getByLabel('Codi').fill(totpCode(secret));
    await page.getByRole('button', { name: 'Verificar' }).click();

    await expect(page.getByTestId('recovery-codes').getByRole('listitem')).toHaveCount(10);
    await page.getByRole('button', { name: 'Els he desat' }).click();

    // La pàgina d'entrada és la safata de treball (ADR-060).
    await expect(page).toHaveURL(/\/inici$/);
    await expect(page.getByTestId('current-user')).toHaveText('Marta Riera');
    await page.getByRole('link', { name: 'Pacients', exact: true }).click();
    const table = page.getByRole('table', { name: 'Pacients' });
    await expect(table).toContainText('Anna Puig');
    await expect(table).toContainText('Pau Vila');
    // Nil Soler és del fisioterapeuta 2.
    await expect(table).not.toContainText('Nil Soler');

    await table.getByRole('link', { name: 'Anna Puig' }).click();
    await expect(page.getByRole('heading', { name: 'Anna Puig' })).toBeVisible();
    await expect(page.getByText('pacient1@erehab.test')).toBeVisible();
  });

  test('refuses patients in the backoffice', async ({ page }) => {
    await submitProfessionalLogin(page, 'pacient1@erehab.test');
    await expect(page.getByRole('alert')).toContainText('no té accés al backoffice');
  });
});
