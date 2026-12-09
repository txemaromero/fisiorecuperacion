import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import {
  API_HEADERS,
  doubleTextSize,
  expectAccessible,
  expectNoHorizontalScroll,
  fillIon,
  fillRegistration,
  loginInApp,
  madridDate,
  madridInMinutes,
  patientAuthorization,
  registerPatient,
  skipOnboarding,
  submitAppLogin,
  submitProfessionalLogin,
  tokenFromMailbox,
  totpCode,
  uniqueEmail,
  waitForSplash,
  yearsAgo,
} from './support';

/**
 * Fase 9 · qualitat (ADR-074): accessibilitat WCAG 2.1 AA de les pantalles que encara no tenien axe, en
 * mode fosc, en castellà i anglès i amb el text al 200 %, i el backoffice amb el teclat. Pacients nous
 * (cap del seed) i admin4 (Calidad Fisiorecuperación), que només fa servir aquest spec per al backoffice.
 */

const MOBILE = { viewport: { width: 412, height: 915 }, hasTouch: true } as const;
const ADMIN = 'admin4@erehab.test';

/** El títol de la pantalla visible de l'app (a la barra o, a l'inici, l'encapçalament). */
async function expectScreenTitle(page: Page, title: string | RegExp): Promise<void> {
  await expect(
    page.locator('ion-title, h1').filter({ hasText: title }).filter({ visible: true }).first(),
  ).toBeVisible();
}

/** Pantalla de l'app amb el text al 200 %: sense desplaçament horitzontal i amb el títol visible. */
async function expectReflow(page: Page, title: string | RegExp, context: string): Promise<void> {
  await expectScreenTitle(page, title);
  await expectNoHorizontalScroll(page, context);
}

/** Id d'un tractament i dels seus exercicis publicats (catàleg públic). */
async function publishedTreatment(
  request: APIRequestContext,
  zone: string,
  name: string,
): Promise<{ id: string; exercises: string[] }> {
  const zoneRes = await request.get(`${URLS.api}/catalog/zones/${zone}/treatments`);
  const body = (await zoneRes.json()) as {
    groups: { treatments: { id: string; name: string }[] }[];
  };
  const treatment = body.groups.flatMap((g) => g.treatments).find((t) => t.name === name)!;
  const detail = (await (
    await request.get(`${URLS.api}/catalog/treatments/${treatment.id}`)
  ).json()) as {
    exercises: { id: string }[];
  };
  return { id: treatment.id, exercises: detail.exercises.map((e) => e.id) };
}

/** Id d'un exercici publicat que surt en buscar `query`. */
async function publishedExercise(request: APIRequestContext, query: string): Promise<string> {
  const res = await request.get(`${URLS.api}/catalog/search?q=${encodeURIComponent(query)}`);
  return ((await res.json()) as { exercises: { id: string }[] }).exercises[0]!.id;
}

// ---------------------------------------------------------------------------
// App sense sessió
// ---------------------------------------------------------------------------

test.describe('Accessibilitat: app sense sessió', () => {
  test.use(MOBILE);

  test('the onboarding, login, registration and public screens pass axe', async ({
    page,
    request,
  }) => {
    // Onboarding (primer cop): els tres passos.
    await page.goto(URLS.mobile);
    await expect(page).toHaveURL(/\/benvinguda$/);
    await waitForSplash(page);
    await expect(page.getByText('Pas 1 de 3')).toBeVisible();
    await expectAccessible(page, "l'onboarding (pas 1)");
    await page.getByRole('button', { name: 'Següent' }).click();
    await page.getByRole('button', { name: 'Següent' }).click();
    await expect(page.getByText(/no substitueix l'atenció personalitzada/)).toBeVisible();
    await expectAccessible(page, "l'onboarding (pas 3)");
    await page.getByRole('button', { name: 'Ara no' }).click();

    // Inici sense sessió.
    await expect(page).toHaveURL(/\/tabs\/inici$/);
    await expect(page.getByRole('heading', { name: 'Fisiorecuperación' })).toBeVisible();
    await expectAccessible(page, "l'inici sense sessió");

    await page.goto(`${URLS.mobile}/login`);
    await waitForSplash(page);
    await expect(page.getByRole('button', { name: 'Iniciar sessió', exact: true })).toBeVisible();
    // El botó per veure la contrasenya, en l'idioma de la app (el d'Ionic només el diu en anglès).
    const toggle = page.getByRole('button', { name: 'Mostrar la contrasenya' });
    await toggle.click();
    await expect(page.getByRole('button', { name: 'Amagar la contrasenya' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expectAccessible(page, "l'inici de sessió");

    // Registre: les dades (amb l'avís de menor) i els consentiments.
    await fillRegistration(page, { fullName: 'Ona Prats', email: uniqueEmail('ona') });
    await expectAccessible(page, 'el registre (dades)');
    await fillIon(page, 'Data de naixement', yearsAgo(14, '06-01'));
    await expect(page.getByTestId('minor-notice')).toBeVisible();
    await expectAccessible(page, "el registre amb l'avís de menor");
    await fillIon(page, 'Data de naixement', yearsAgo(40));
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.locator('ion-checkbox[data-consent="TERMS"]')).toBeVisible();
    await expectAccessible(page, 'el registre (consentiments)');

    // Textos legals, xarxes, privadesa i un exercici del catàleg (contingut públic).
    await page.goto(`${URLS.mobile}/legal/privacy`);
    await waitForSplash(page);
    await expectScreenTitle(page, 'Política de privadesa');
    await expect(page.getByRole('article')).toContainText('Versió 1.2');
    await expectAccessible(page, 'un text legal');
    for (const [path, name] of [
      ['/configuracio/xarxes', 'les xarxes socials'],
      ['/configuracio/privadesa', 'la privadesa'],
    ] as const) {
      await page.goto(`${URLS.mobile}${path}`);
      await waitForSplash(page);
      await expect(page.locator('ion-content').filter({ visible: true }).first()).toBeVisible();
      await expectAccessible(page, name);
    }
    const exercise = await publishedExercise(request, 'talo');
    await page.goto(`${URLS.mobile}/exercici/${exercise}`);
    await waitForSplash(page);
    await expect(page.getByTestId('exercise-title')).toBeVisible();
    await expectAccessible(page, "l'exercici obert des del xat");
  });

  test('the email confirmation, password and guardian screens pass axe', async ({
    page,
    request,
  }) => {
    await skipOnboarding(page);
    const email = uniqueEmail('pol');
    await registerPatient(request, { fullName: 'Pol Riba', email }, { verify: false });

    await page.goto(`${URLS.mobile}/verificar-email?token=enllac-caducat`);
    await waitForSplash(page);
    await expect(page.getByRole('heading', { name: "No s'ha pogut confirmar" })).toBeVisible();
    await expectAccessible(page, "la confirmació del correu amb l'enllaç caducat");
    const token = await tokenFromMailbox(request, email, '/verificar-email');
    await page.goto(`${URLS.mobile}/verificar-email?token=${token}`);
    await expect(page.getByRole('heading', { name: 'Correu confirmat' })).toBeVisible();
    await expectAccessible(page, 'el correu confirmat');

    await page.goto(`${URLS.mobile}/contrasenya-oblidada`);
    await waitForSplash(page);
    await expectAccessible(page, 'la contrasenya oblidada');
    await fillIon(page, 'Email', email);
    await page.getByRole('button', { name: "Enviar l'enllaç" }).click();
    await expect(page.getByText(/rebràs un correu amb l'enllaç/)).toBeVisible();
    await expectAccessible(page, 'la contrasenya oblidada (enllaç enviat)');

    await page.goto(`${URLS.mobile}/restablir-contrasenya?token=enllac-caducat`);
    await waitForSplash(page);
    await fillIon(page, 'Contrasenya nova', 'una-contrasenya-nova');
    await fillIon(page, 'Repeteix-la', 'una-altra-contrasenya');
    await page.getByRole('button', { name: 'Desar la contrasenya' }).click();
    await expect(page.getByRole('alert')).toContainText('no coincideixen');
    await expectAccessible(page, 'la contrasenya nova amb un error');

    // Invitació del tutor d'un menor.
    const minor = uniqueEmail('biel');
    const guardian = uniqueEmail('pare');
    const res = await request.post(`${URLS.api}/auth/register`, {
      headers: API_HEADERS,
      data: {
        email: minor,
        password: 'una-contrasenya-de-prova',
        fullName: 'Biel Riba',
        birthDate: yearsAgo(13, '02-02'),
        locale: 'ca',
        consents: [],
        guardianEmail: guardian,
      },
    });
    expect(res.status()).toBeLessThan(300);
    const invitation = await tokenFromMailbox(request, guardian, '/tutor');
    await page.goto(`${URLS.mobile}/tutor?token=${invitation}`);
    await waitForSplash(page);
    await expect(page.getByText('Biel Riba', { exact: false }).first()).toBeVisible();
    await expect(page.locator('ion-checkbox[data-consent="TERMS"]')).toBeVisible();
    await expectAccessible(page, 'la invitació del tutor');
  });
});

// ---------------------------------------------------------------------------
// App amb sessió (pacients nous, sense pla)
// ---------------------------------------------------------------------------

test.describe('Accessibilitat: app amb sessió', () => {
  test.use(MOBILE);

  test('the consents review, notifications and history pass axe', async ({ page, request }) => {
    const email = uniqueEmail('aina');
    await registerPatient(request, { fullName: 'Aina Vives', email });
    // Retira el consentiment de dades de salut: l'app el torna a demanar a «Consentiments».
    const headers = await patientAuthorization(request, email);
    const revoked = await request.post(`${URLS.api}/me/consents`, {
      headers,
      data: { consents: [{ type: 'HEALTH_DATA', granted: false }] },
    });
    expect(revoked.status()).toBeLessThan(300);

    await skipOnboarding(page);
    await submitAppLogin(page, email);
    await expect(page).not.toHaveURL(/\/login/);
    await page.goto(`${URLS.mobile}/consentiments`);
    await waitForSplash(page);
    const checkbox = page.locator('ion-checkbox[data-consent="HEALTH_DATA"]');
    await expect(checkbox).toBeVisible();
    await expectAccessible(page, 'la revisió dels consentiments');
    await checkbox.click();
    await page.getByRole('button', { name: /Acceptar/ }).click();
    // Desat: la pantalla continua cap a la app (si no, la ruta següent tornaria aquí).
    await expect(page).not.toHaveURL(/\/consentiments/);

    await page.goto(`${URLS.mobile}/configuracio/notificacions`);
    await waitForSplash(page);
    await expectScreenTitle(page, 'Notificacions');
    await expectAccessible(page, 'les notificacions');
    await page.goto(`${URLS.mobile}/configuracio/historial`);
    await waitForSplash(page);
    await expect(page.getByText('Encara no tens cap pla de tractament.')).toBeVisible();
    await expectAccessible(page, "l'historial sense plans");
  });

  for (const { locale, lang, home, settings, login, register } of [
    {
      locale: 'es-ES',
      lang: 'es' as const,
      home: 'FISIOTERAPIA ONLINE',
      settings: 'Configuración',
      login: 'Iniciar sesión',
      register: 'Crear cuenta',
    },
    {
      locale: 'en-GB',
      lang: 'en' as const,
      home: 'ONLINE PHYSIOTHERAPY',
      settings: 'Settings',
      login: 'Sign in',
      register: 'Create account',
    },
  ]) {
    test(`the app in ${lang} passes axe and sets html[lang]`, async ({ browser, request }) => {
      const context = await browser.newContext({ ...MOBILE, locale });
      const page = await context.newPage();
      await skipOnboarding(page);
      await page.goto(`${URLS.mobile}/tabs/inici`);
      await waitForSplash(page);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expect(page.getByText(home)).toBeVisible();
      await expectAccessible(page, `l'inici sense sessió (${lang})`);
      await page.goto(`${URLS.mobile}/login`);
      await waitForSplash(page);
      await expect(page.getByRole('button', { name: login, exact: true })).toBeVisible();
      await expectAccessible(page, `l'inici de sessió (${lang})`);
      await page.goto(`${URLS.mobile}/registre`);
      await waitForSplash(page);
      await expectScreenTitle(page, register);
      await expectAccessible(page, `el registre (${lang})`);

      // Amb sessió: el compte és en aquest idioma.
      const email = uniqueEmail(`idioma-${lang}`);
      await registerPatient(request, { fullName: 'Mar Soler', email }, { locale: lang });
      await page.goto(`${URLS.mobile}/login`);
      await waitForSplash(page);
      await page.getByLabel('Email').first().fill(email);
      await page
        .getByLabel(lang === 'es' ? 'Contraseña' : 'Password')
        .first()
        .fill('erehab-dev-2026');
      await page.getByRole('button', { name: login, exact: true }).click();
      await expect(page).toHaveURL(/\/tabs\/inici$/);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
      await expectAccessible(page, `l'inici amb sessió (${lang})`);
      await page.getByRole('tab', { name: settings }).click();
      await expectScreenTitle(page, settings);
      await expectAccessible(page, `la configuració (${lang})`);
      await context.close();
    });
  }
});

// ---------------------------------------------------------------------------
// Backoffice (admin4) i l'app d'un pacient amb pla: en sèrie (un sol alta del TOTP)
// ---------------------------------------------------------------------------

test.describe('Accessibilitat: backoffice i app amb un pla', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });
  test.slow();

  const patient = { fullName: 'Queralt Mir', email: uniqueEmail('queralt') };
  let bo: Page;
  let secret = '';
  /** Darrer pas de temps del TOTP fet servir (l'API no accepta un codi del mateix pas o d'abans). */
  let usedStep = 0;
  let patientId = '';
  let planId = '';
  let treatmentId = '';

  /** Codi TOTP d'un pas posterior al darrer fet servir (com a molt, el pas següent a l'actual). */
  async function freshCode(): Promise<string> {
    for (;;) {
      const current = Math.floor(Date.now() / 30_000);
      const step = Math.max(current, usedStep + 1);
      if (step <= current + 1) {
        usedStep = step;
        return totpCode(secret, step * 30_000 + 1_000);
      }
      await new Promise((resolve) => setTimeout(resolve, 1_000));
    }
  }

  /** Segon accés d'admin4 en un context nou (amb el codi de l'app autenticadora). */
  async function loginAgain(browser: Browser, options: Parameters<Browser['newContext']>[0]) {
    const page = await (await browser.newContext(options)).newPage();
    await submitProfessionalLogin(page, ADMIN);
    await expect(page.getByRole('heading', { name: 'Segon factor' })).toBeVisible();
    return page;
  }

  /** Capçalera `Authorization` d'admin4 (la del backoffice, per crear el pla per l'API). */
  async function adminAuthorization(): Promise<Record<string, string>> {
    const [request] = await Promise.all([
      bo.waitForRequest((r) => r.url().includes('/api/bo/') && !!r.headers()['authorization']),
      bo.goto(`${URLS.backoffice}/pacients`),
    ]);
    return { ...API_HEADERS, Authorization: request.headers()['authorization']! };
  }

  test.afterAll(async () => {
    await bo?.context().close();
  });

  test('the back-office login, second factor and password pages pass axe', async ({
    browser,
    request,
  }) => {
    // El pacient del pla (amb el consentiment d'analítica, per a la secció «Ús de l'app»).
    await registerPatient(request, patient, { analytics: true });

    bo = await (await browser.newContext()).newPage();
    await bo.goto(`${URLS.backoffice}/contrasenya-oblidada`);
    await expect(bo.getByRole('heading', { level: 1, name: 'Contrasenya oblidada' })).toBeVisible();
    await expectAccessible(bo, 'la contrasenya oblidada del backoffice');
    await bo.getByLabel('Email').fill(uniqueEmail('ningu'));
    await bo.getByRole('button', { name: "Enviar l'enllaç" }).click();
    await expect(bo.getByRole('status')).toBeVisible();
    await expectAccessible(bo, 'la contrasenya oblidada del backoffice (enviada)');

    await bo.goto(`${URLS.backoffice}/restablir-contrasenya?token=enllac-caducat`);
    await bo.getByLabel('Contrasenya nova').fill('una-contrasenya-nova');
    await bo.getByLabel('Repeteix-la').fill('una-altra-contrasenya');
    await bo.getByRole('button', { name: 'Desar' }).click();
    await expect(bo.getByRole('alert')).toContainText('no coincideixen');
    await expectAccessible(bo, 'la contrasenya nova del backoffice amb un error');

    await bo.goto(`${URLS.backoffice}/login`);
    await expect(bo.getByRole('heading', { level: 1 })).toBeVisible();
    await expectAccessible(bo, "l'inici de sessió del backoffice");

    // Alta del segon factor: QR, codi i codis de recuperació.
    await submitProfessionalLogin(bo, ADMIN);
    await expect(bo.getByRole('heading', { name: 'Activa el segon factor' })).toBeVisible();
    await expect(bo.getByRole('img', { name: /Codi QR/ })).toBeVisible();
    await expectAccessible(bo, "l'alta del segon factor");
    secret = (await bo.getByTestId('totp-secret').textContent())!.replace(/\s/g, '');
    await bo.getByLabel('Codi').fill(await freshCode());
    await bo.getByRole('button', { name: 'Verificar' }).click();
    await expect(bo.getByTestId('recovery-codes').getByRole('listitem')).toHaveCount(10);
    await expectAccessible(bo, 'els codis de recuperació');
    await bo.getByRole('button', { name: 'Els he desat' }).click();
    await expect(bo).toHaveURL(/\/inici$/);
  });

  test('keyboard: skip link, navigation, a select and a dialog that traps and returns focus', async () => {
    await bo.goto(`${URLS.backoffice}/inici`);
    await expect(bo.getByRole('heading', { level: 1, name: 'Safata de treball' })).toBeVisible();

    // El primer Tab va a «Saltar al contingut», que es veu, i Enter porta el focus al contingut.
    await bo.keyboard.press('Tab');
    const skip = bo.getByRole('link', { name: 'Saltar al contingut' });
    await expect(skip).toBeFocused();
    await expect(skip).toBeInViewport();
    await expectAccessible(bo, "l'enllaç per saltar al contingut");
    await bo.keyboard.press('Enter');
    await expect(bo.locator('main')).toBeFocused();
    await expect(bo).toHaveURL(/\/inici$/);
    await bo.keyboard.press('Tab');
    expect(await bo.evaluate(() => !!document.activeElement?.closest('main'))).toBe(true);

    // La navegació, en ordre, amb el Tab; Enter obre la secció.
    await bo.reload();
    await expect(bo.getByRole('heading', { level: 1, name: 'Safata de treball' })).toBeVisible();
    await bo.keyboard.press('Tab');
    await expect(skip).toBeFocused();
    const nav = bo.getByRole('navigation', { name: 'Seccions' });
    for (const name of [
      /^Inici/,
      /^Pacients/,
      /^Xat/,
      /^Tele-consultes/,
      /^Alertes/,
      /^Mètriques/,
      /^Catàleg/,
    ]) {
      await bo.keyboard.press('Tab');
      await expect(nav.getByRole('link', { name })).toBeFocused();
    }
    await bo.keyboard.press('Tab');
    await expect(nav.getByRole('button', { name: /Administració/ })).toBeFocused();
    await bo.keyboard.press('Shift+Tab');
    await bo.keyboard.press('Enter');
    await expect(bo).toHaveURL(/\/cataleg$/);

    // Un desplegable de Material: s'obre, es tria i es tanca amb el teclat.
    await bo.goto(`${URLS.backoffice}/administracio/usuaris`);
    const role = bo.getByRole('combobox', { name: 'Rol' });
    await role.focus();
    await bo.keyboard.press('Enter');
    const listbox = bo.getByRole('listbox');
    await expect(listbox).toBeVisible();
    // L'opció activa és la que indica `aria-activedescendant` (el focus es queda al desplegable). Primer
    // s'espera que el panell estigui a punt: amb el desplegable tancat, la fletxa canvia el valor.
    const activeOption = () =>
      bo.evaluate(() => {
        const id = document.activeElement?.getAttribute('aria-activedescendant');
        return id ? (document.getElementById(id)?.textContent?.trim() ?? null) : null;
      });
    await expect.poll(activeOption).toBe('Tots els rols');
    await bo.keyboard.press('ArrowDown');
    await expect.poll(activeOption).toBe('Pacient');
    await bo.keyboard.press('Enter');
    await expect(listbox).toHaveCount(0);
    await expect(role).toContainText('Pacient');
    await expect(role).toBeFocused();
    const table = bo.getByTestId('users-table');
    await expect(table).not.toContainText('Fisioterapeuta');

    // Un diàleg de confirmació: el focus hi queda atrapat i torna al botó en tancar-lo.
    await bo.getByLabel('Nom o email').fill(patient.email);
    await bo.keyboard.press('Enter');
    const row = bo.locator(`[data-user="${patient.email}"]`);
    await expect(table.getByRole('row')).toHaveCount(2);
    const block = row.getByRole('button', { name: 'Bloquejar' });
    await block.focus();
    await bo.keyboard.press('Enter');
    const dialog = bo.getByRole('dialog');
    await expect(dialog).toBeVisible();
    const focusInDialog = () =>
      bo.evaluate(() => !!document.activeElement?.closest('mat-dialog-container'));
    await expect.poll(focusInDialog).toBe(true);
    for (let i = 0; i < 4; i++) {
      await bo.keyboard.press('Tab');
      expect(await focusInDialog(), `focus dins del diàleg després de ${i + 1} Tab`).toBe(true);
    }
    await bo.keyboard.press('Shift+Tab');
    expect(await focusInDialog()).toBe(true);
    await expectAccessible(bo, 'el diàleg de confirmació');
    await bo.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(block).toBeFocused();
    await expect(row).toContainText('Actiu');
  });

  test('the patients list, plan editor, chat list, a treatment and the app usage pass axe', async ({
    request,
  }) => {
    const authorization = await adminAuthorization();
    const patients = (await (
      await request.get(`${URLS.api}/bo/patients`, { headers: authorization })
    ).json()) as { id: string; email?: string; fullName: string }[];
    patientId = patients.find((p) => p.fullName === patient.fullName)!.id;

    // Pla d'avui per l'API: una sessió avui més tard i un ajust de càrrega d'un exercici que no és
    // del tractament (surt com a «Exercici no publicat» a l'editor).
    const treatment = await publishedTreatment(request, 'cervicals', 'Cervicàlgia mecànica');
    treatmentId = treatment.id;
    const outside = await publishedExercise(request, 'talo');
    const later = madridInMinutes(60);
    const created = await request.post(`${URLS.api}/bo/plans`, {
      headers: authorization,
      data: {
        patientId,
        startDate: madridDate(),
        goal: 'Menys dolor cervical a la feina',
        phases: [
          {
            treatmentId: treatment.id,
            durationDays: 7,
            weekdays: [1, 2, 3, 4, 5, 6, 7],
            suggestedTime: later.date === madridDate() ? later.time : '23:59',
            overrides: [
              { exerciseId: treatment.exercises[0]!, load: { sets: 4 } },
              { exerciseId: outside, load: { reps: 12 } },
            ],
          },
        ],
      },
    });
    expect(created.status(), await created.text()).toBeLessThan(300);
    planId = ((await created.json()) as { id: string }).id;

    // Visites de l'app (analítica pròpia) perquè la secció «Ús de l'app» tingui dades.
    const analytics = await request.post(`${URLS.api}/me/analytics`, {
      headers: await patientAuthorization(request, patient.email),
      data: {
        visits: [
          { screen: '/tabs/inici', day: madridDate(), count: 3 },
          { screen: '/sessio/:id', day: madridDate(), count: 1 },
        ],
      },
    });
    expect(analytics.status()).toBe(202);

    // Pacients: tots i, amb el filtre, només els que no tenen fisioterapeuta.
    await bo.goto(`${URLS.backoffice}/pacients`);
    await expect(bo.getByRole('table', { name: 'Pacients' })).toContainText(patient.fullName);
    await expectAccessible(bo, 'la llista de pacients');
    await bo.getByTestId('patients-filter').getByText('Sense fisioterapeuta').click();
    await expect(bo.getByTestId('patients-count')).toBeVisible();
    await expectAccessible(bo, 'la llista de pacients sense fisioterapeuta');

    await bo.goto(`${URLS.backoffice}/plans/${planId}/editar`);
    await expect(bo.getByRole('heading', { level: 1 })).toContainText(patient.fullName);
    await expect(bo.getByTestId('plan-unpublished-override')).toHaveCount(1);
    await expect(bo.getByTestId('plan-unpublished-override')).toContainText('Exercici no publicat');
    await expectAccessible(bo, "l'editor del pla");

    await bo.goto(`${URLS.backoffice}/xat`);
    await expect(bo.getByRole('heading', { name: 'Horari del xat' })).toBeVisible();
    await expectAccessible(bo, 'la llista de converses i l’horari del xat');

    await bo.goto(`${URLS.backoffice}/cataleg/tractaments/${treatmentId}`);
    await expect(bo.getByTestId('editorial-status')).toContainText('Publicat');
    await expectAccessible(bo, 'la fitxa d’un tractament');

    await bo.goto(`${URLS.backoffice}/metriques`);
    const usage = bo.getByTestId('metrics-usage');
    await expect(usage.getByRole('heading', { name: /Ús de l.app/ })).toBeVisible();
    await expect(usage.getByTestId('metrics-usage-screens')).toContainText('Sessió del pla');
    await expectAccessible(bo, "les mètriques amb l'ús de l'app");
  });

  test('dark mode: the main screens of the app pass axe', async ({ browser }) => {
    const context = await browser.newContext({ ...MOBILE, colorScheme: 'dark' });
    const app = await context.newPage();
    await skipOnboarding(app);
    await app.goto(`${URLS.mobile}/login`);
    await waitForSplash(app);
    await expectAccessible(app, "l'inici de sessió en mode fosc");
    await loginInApp(app, patient.email);
    const today = app.getByTestId('today');
    await expect(today).toContainText('Cervicàlgia mecànica');
    await expectAccessible(app, "l'inici en mode fosc");

    await today.getByRole('link', { name: 'Començar sessió' }).click();
    await expect(app.getByTestId('exercise-title')).toBeVisible();
    await expectAccessible(app, 'la sessió en mode fosc');

    await app.goto(`${URLS.mobile}/tabs/calendari`);
    await waitForSplash(app);
    await expect(app.locator(`er-calendar [data-date="${madridDate()}"]`)).toHaveAttribute(
      'aria-label',
      /avui, 1 sessió: 1 pendent/,
    );
    await expectAccessible(app, 'el calendari en mode fosc');

    await app.getByRole('tab', { name: 'Xat' }).click();
    await app.getByLabel('Escriu un missatge').fill('Hola! Puc fer la sessió al vespre?');
    await app.getByRole('button', { name: 'Enviar' }).click();
    await expect(app.locator('er-chat-message.mine')).toContainText('al vespre');
    await expectAccessible(app, 'el xat en mode fosc');

    await app.getByRole('tab', { name: 'Exercicis' }).click();
    await expectScreenTitle(app, 'Selecciona una zona');
    await expectAccessible(app, 'el mapa corporal en mode fosc');

    await app.getByRole('tab', { name: 'Configuració' }).click();
    await expectScreenTitle(app, 'Configuració');
    await expectAccessible(app, 'la configuració en mode fosc');
    await context.close();
  });

  test('dark mode: the second factor and the main back-office screens pass axe', async ({
    browser,
  }) => {
    const page = await loginAgain(browser, { colorScheme: 'dark' });
    await expectAccessible(page, 'el segon factor (codi) en mode fosc');
    await page.emulateMedia({ colorScheme: 'light' });
    await expectAccessible(page, 'el segon factor (codi)');
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.getByLabel('Codi').fill(await freshCode());
    await page.getByRole('button', { name: 'Verificar' }).click();
    await expect(page).toHaveURL(/\/inici$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Safata de treball' })).toBeVisible();
    await expectAccessible(page, 'la safata de treball en mode fosc');

    await page.goto(`${URLS.backoffice}/pacients/${patientId}`);
    await expect(page.getByRole('heading', { level: 1, name: patient.fullName })).toBeVisible();
    await expect(page.getByTestId('assign-physio')).toBeVisible();
    await expectAccessible(page, 'la fitxa del pacient en mode fosc');

    await page.goto(`${URLS.backoffice}/plans/${planId}`);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(patient.fullName);
    await expectAccessible(page, 'el pla en mode fosc');

    await page.goto(`${URLS.backoffice}/metriques`);
    await expect(page.getByTestId('metrics-usage-screens')).toBeVisible();
    await expectAccessible(page, 'les mètriques en mode fosc');
    await page.context().close();
  });

  test('the back office in Spanish and English passes axe and sets html[lang]', async () => {
    for (const { name, lang, patients, metrics } of [
      { name: 'Castellano', lang: 'es', patients: 'Pacientes', metrics: 'Métricas' },
      { name: 'English', lang: 'en', patients: 'Patients', metrics: 'Metrics' },
    ]) {
      await bo.goto(`${URLS.backoffice}/inici`);
      await bo.getByTestId('language-menu').click();
      await bo.getByRole('menuitem', { name }).click();
      await expect(bo.locator('html')).toHaveAttribute('lang', lang);
      await expect(bo.getByRole('heading', { level: 1 })).toBeVisible();
      await expectAccessible(bo, `la safata de treball (${lang})`);
      await bo.getByRole('link', { name: patients, exact: true }).click();
      await expect(bo.getByRole('heading', { level: 1, name: patients })).toBeVisible();
      await expectAccessible(bo, `els pacients (${lang})`);
      await bo.getByRole('link', { name: metrics, exact: true }).click();
      await expect(bo.getByRole('heading', { level: 1, name: metrics })).toBeVisible();
      await expectAccessible(bo, `les mètriques (${lang})`);
    }
    await bo.getByTestId('language-menu').click();
    await bo.getByRole('menuitem', { name: 'Català' }).click();
    await expect(bo.locator('html')).toHaveAttribute('lang', 'ca');
  });

  test('back office: text at 200 % reflows without horizontal scroll', async () => {
    // 1280×720 (la mida per defecte del projecte).
    await bo.setViewportSize({ width: 1280, height: 720 });
    for (const path of [
      '/inici',
      '/pacients',
      `/pacients/${patientId}`,
      `/plans/${planId}`,
      `/plans/${planId}/editar`,
      '/xat',
      '/tele-consultes',
      '/alertes',
      '/metriques',
      '/cataleg',
      '/administracio/usuaris',
    ]) {
      await bo.goto(`${URLS.backoffice}${path}`);
      await expect(bo.getByRole('heading', { level: 1 })).toBeVisible();
      await doubleTextSize(bo);
      await expect(bo.getByRole('heading', { level: 1 })).toBeInViewport();
      await expectNoHorizontalScroll(bo, `${path} del backoffice al 200 %`);
    }
  });

  test('app: text at 200 % reflows without horizontal scroll', async ({ browser }) => {
    // 412×915: l'inici de sessió i les pantalles principals del pacient amb pla (la navegació dins de
    // l'app conserva l'estil afegit).
    const context = await browser.newContext(MOBILE);
    const app = await context.newPage();
    await skipOnboarding(app);
    await app.goto(`${URLS.mobile}/login`);
    await waitForSplash(app);
    await doubleTextSize(app);
    await expectReflow(app, 'Iniciar sessió', "l'inici de sessió");
    await fillIon(app, 'Email', patient.email);
    await fillIon(app, 'Contrasenya', 'erehab-dev-2026');
    await app.getByRole('button', { name: 'Iniciar sessió', exact: true }).click();
    await expect(app).toHaveURL(/\/tabs\/inici$/);
    await expectReflow(app, 'Fisiorecuperación', "l'inici");
    await app.getByTestId('today').getByRole('link', { name: 'Començar sessió' }).click();
    await expect(app.getByTestId('exercise-title')).toBeVisible();
    await expectReflow(app, /Sessió|Cervicàlgia/, 'la sessió');
    // La sessió no té la barra de pestanyes: enrere (sense recarregar) fins a l'inici.
    await app.goBack();
    await expect(app).toHaveURL(/\/tabs\/inici$/);
    for (const [tab, title] of [
      ['Exercicis', 'Selecciona una zona'],
      ['Xat', 'Xat'],
      ['Tele Fisio', 'Tele Fisio'],
      ['Calendari', 'Calendari'],
      ['Configuració', 'Configuració'],
    ] as const) {
      await app.getByRole('tab', { name: tab }).click({ timeout: 10_000 });
      await expectReflow(app, title, `la pestanya ${tab}`);
    }
    await context.close();
  });
});
