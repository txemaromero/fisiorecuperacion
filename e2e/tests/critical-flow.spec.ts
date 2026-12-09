import { type Browser, expect, type Page, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import {
  expectAccessible,
  loginInApp,
  loginProfessional,
  madridDate,
  madridInMinutes,
  registerInApp,
  skipOnboarding,
  uniqueEmail,
  waitForSplash,
} from './support';

/**
 * Fase 9 · flux crític de punta a punta (ADR-074): un pacient nou es registra, l'administració
 * li assigna el fisioterapeuta, el fisioterapeuta crea el pla, el pacient fa la sessió d'avui i la valora
 * malament, el fisioterapeuta veu l'alerta i respon pel xat, fan una tele-consulta i el pla s'acaba amb el
 * qüestionari final i la decisió. Usuaris del seed que només fa servir aquest spec: admin3 (Coordinació
 * Fisiorecuperación) i fisio5 (Sergi Roca, sense pacients). Les passes van en sèrie i sense reintents: cada
 * professional dona d'alta el TOTP una sola vegada i cada pas depèn de l'anterior.
 */

const PATIENT = { fullName: 'Berta Serra', email: uniqueEmail('berta') };
const TREATMENT = 'Espatlla rígida (capsulitis adhesiva)';
const MEET = 'https://meet.google.com/flx-crtc-xyz';
const WEEKDAYS = ['Dilluns', 'Dimarts', 'Dimecres', 'Dijous', 'Divendres', 'Dissabte', 'Diumenge'];

/** Hora d'avui (Madrid) per a la sessió: d'aquí a una hora, o les 23:59 si ja seria demà. */
function sessionTimeToday(): string {
  const later = madridInMinutes(60);
  return later.date === madridDate() ? later.time : '23:59';
}

test.describe('Fase 9: flux crític de punta a punta', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });
  test.slow();

  /** L'app del pacient (mòbil) i el backoffice de l'administració i del fisioterapeuta. */
  let app: Page;
  let coordinator: Page | undefined;
  let physio: Page;
  let planUrl: string;
  /** Hora de la sessió d'avui (es calcula una vegada: entre passes pot canviar el minut). */
  let sessionTime: string;

  async function openPatientRecord(bo: Page): Promise<void> {
    await bo.goto(`${URLS.backoffice}/pacients`);
    await bo
      .getByRole('table', { name: 'Pacients' })
      .getByRole('link', { name: PATIENT.fullName })
      .click();
    await expect(bo.getByRole('heading', { level: 1, name: PATIENT.fullName })).toBeVisible();
  }

  async function newAppPage(browser: Browser): Promise<Page> {
    const context = await browser.newContext({
      viewport: { width: 412, height: 915 },
      hasTouch: true,
    });
    const page = await context.newPage();
    await skipOnboarding(page);
    return page;
  }

  test.afterAll(async () => {
    await app?.context().close();
    await coordinator?.context().close();
    await physio?.context().close();
  });

  test('1 · a new adult patient registers, accepts the consents, confirms the email and logs in', async ({
    browser,
    request,
  }) => {
    app = await newAppPage(browser);
    await registerInApp(app, request, PATIENT);
    await loginInApp(app, PATIENT.email);
    await expect(app.getByText(`Hola, ${PATIENT.fullName}`)).toBeVisible();
    // Encara sense pla: l'inici convida a mirar els exercicis.
    await expect(app.getByRole('link', { name: 'Veure exercicis' })).toBeVisible();
  });

  test('2 · the administration assigns the physio from the patient record', async ({ browser }) => {
    coordinator = await loginProfessional(browser, 'admin3@erehab.test');
    // Filtre de la llista: el pacient nou encara no té fisioterapeuta.
    await coordinator.getByTestId('patients-filter').getByText('Sense fisioterapeuta').click();
    const table = coordinator.getByRole('table', { name: 'Pacients' });
    const row = table.getByRole('row').filter({ hasText: PATIENT.fullName });
    await expect(row).toContainText('Sense assignar');
    await row.getByRole('link', { name: PATIENT.fullName }).click();
    await expect(
      coordinator.getByRole('heading', { level: 1, name: PATIENT.fullName }),
    ).toBeVisible();
    await expect(coordinator.getByTestId('patient-physio')).toHaveText('Sense assignar');

    // Amb el teclat: l'etiqueta flotant de Material tapa el centre del desplegable.
    await coordinator.getByTestId('assign-physio').focus();
    await coordinator.keyboard.press('Enter');
    await coordinator.getByRole('option', { name: 'Sergi Roca' }).click();
    await expectAccessible(coordinator, 'la fitxa amb el control per assignar el fisioterapeuta');
    await coordinator.getByTestId('assign-physio-save').click();
    const dialog = coordinator.getByRole('dialog');
    await expect(dialog).toContainText(
      `Sergi Roca passarà a ser el fisioterapeuta de ${PATIENT.fullName}`,
    );
    await expectAccessible(coordinator, "la confirmació de l'assignació");
    await dialog.getByRole('button', { name: 'Assignar' }).click();
    await expect(coordinator.getByTestId('patient-physio')).toHaveText('Sergi Roca');
    await expect(
      coordinator.getByRole('status').filter({ hasText: 'S’ha assignat Sergi Roca' }),
    ).toBeVisible();
  });

  test('3 · the physio creates a daily plan that starts today with «Nou pla»', async ({
    browser,
  }) => {
    physio = await loginProfessional(browser, 'fisio5@erehab.test');
    // Ara el pacient és seu: és l'únic de la llista.
    await openPatientRecord(physio);
    await physio.getByRole('link', { name: 'Nou pla' }).click();
    await expect(
      physio.getByRole('heading', { level: 1, name: `Nou pla per a ${PATIENT.fullName}` }),
    ).toBeVisible();

    // Sempre dd/mm/aaaa i 24 h (ADR-092). El Chromium de Playwright té la interfície en anglès dels EUA:
    // abans, el camp natiu hi mostrava «12/08/2026» i «06:00 PM».
    await expect(physio.getByLabel("Data d'inici")).toHaveValue(
      madridDate().split('-').reverse().join('/'),
    );
    await expect(physio.getByLabel('Hora suggerida')).toHaveValue('18:00');
    await expect(physio.getByRole('button', { name: 'Obrir el calendari' })).toBeVisible();
    await physio.getByLabel('Objectiu (opcional)').fill("Recuperar la mobilitat de l'espatlla");
    await physio.getByRole('combobox', { name: 'Tractament' }).focus();
    await physio.keyboard.press('Enter');
    await physio.getByRole('option', { name: TREATMENT }).click();
    await physio.getByLabel('Durada (dies)').fill('3');
    sessionTime = sessionTimeToday();
    await physio.getByLabel('Hora suggerida').fill(sessionTime);
    // Cada dia de la setmana (per defecte, dilluns, dimecres i divendres).
    for (const day of WEEKDAYS) {
      const toggle = physio.getByRole('button', { name: day, exact: true });
      if ((await toggle.getAttribute('aria-pressed')) !== 'true') await toggle.click();
      await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    }
    await expectAccessible(physio, '«Nou pla»');
    await physio.getByRole('button', { name: 'Crear el pla' }).click();

    await expect(physio).toHaveURL(/\/plans\/[0-9a-f-]+$/);
    planUrl = physio.url();
    await expect(
      physio.getByRole('heading', {
        level: 1,
        name: new RegExp(`Pla de tractament de ${PATIENT.fullName}`),
      }),
    ).toContainText('Actiu');
    await expect(physio.getByText(TREATMENT).first()).toBeVisible();
  });

  test('4 · the patient does today’s session and rates it 3/10, and the physio sees the alert', async () => {
    await app.goto(`${URLS.mobile}/tabs/inici`);
    await waitForSplash(app);
    const today = app.getByTestId('today');
    await expect(today).toContainText(sessionTime);
    await expect(today).toContainText(TREATMENT);
    await today.getByRole('link', { name: 'Començar sessió' }).click();
    await expect(app).toHaveURL(/\/sessio\/[0-9a-f-]+$/);
    await expect(app.getByTestId('exercise-title')).toBeVisible();
    await app.getByRole('button', { name: 'Marcar com a fet' }).click();
    await app.getByRole('button', { name: 'Finalitzar sessió' }).click();

    await expect(app).toHaveURL(/\/valoracio$/);
    await app.getByLabel('Com valores la sessió?').fill('3');
    await app
      .getByLabel(/Vols afegir-hi alguna cosa/)
      .fill("Em fa mal l'espatlla en aixecar el braç");
    await app.getByRole('button', { name: 'OK' }).click();
    await expect(app.getByText(/fisioterapeuta ho revisarà/)).toBeVisible();
    await expect(app).toHaveURL(/\/tabs\/inici$/);
    await expect(today).toContainText('Feta');

    // Backoffice: la safata de treball i les alertes del fisioterapeuta.
    await physio.goto(`${URLS.backoffice}/inici`);
    await expect(
      physio.getByTestId('inbox-alert').filter({ hasText: PATIENT.fullName }),
    ).toHaveAttribute('data-alert-type', 'LOW_RATING');
    await physio.getByRole('link', { name: 'Alertes' }).click();
    const alert = physio
      .locator('[data-alert-type="LOW_RATING"]')
      .filter({ hasText: PATIENT.fullName });
    await expect(alert).toContainText('Valoració baixa');
    await expect(alert).toContainText('valoració 3/10');
    await expect(alert).toContainText("Em fa mal l'espatlla en aixecar el braç");
  });

  test('5 · from the alert the physio replies by chat and the reply reaches the app in real time', async () => {
    // App: el pacient té el xat obert.
    await app.getByRole('tab', { name: 'Xat' }).click();
    await expect(app).toHaveURL(/\/tabs\/xat$/);
    await expect(app.getByText(/Parles amb Sergi Roca/)).toBeVisible();

    // Backoffice: de l'alerta a la fitxa i d'allà a la conversa.
    await physio
      .locator('[data-alert-type="LOW_RATING"]')
      .filter({ hasText: PATIENT.fullName })
      .getByRole('link', { name: PATIENT.fullName })
      .click();
    await expect(physio.getByRole('heading', { level: 1, name: PATIENT.fullName })).toBeVisible();
    await physio.getByRole('button', { name: 'Obrir el xat' }).click();
    await expect(physio).toHaveURL(/\/xat\/[0-9a-f-]+$/);
    await expect(
      physio.getByRole('heading', { name: `Xat amb ${PATIENT.fullName}` }),
    ).toBeVisible();
    const reply = 'Hola, Berta: avui fes només la meitat de repeticions i em dius com va.';
    await physio.getByRole('textbox', { name: 'Missatge', exact: true }).fill(reply);
    await physio.getByRole('button', { name: 'Enviar', exact: true }).click();
    await expect(physio.getByRole('log', { name: 'Missatges' })).toContainText(reply);

    // App: arriba sense recarregar (Socket.IO).
    const received = app.locator('er-chat-message.theirs').filter({ hasText: reply });
    await expect(received).toBeVisible();
    await expect(received).toContainText('Sergi Roca');
  });

  test('6 · the patient asks for a Tele Fisio, the physio schedules it with Meet and records the outcome', async () => {
    // La pàgina de Meet no es carrega de debò.
    await app.context().route('https://meet.google.com/**', (route) =>
      route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: '<!doctype html><title>Meet</title>',
      }),
    );
    await app.getByRole('tab', { name: 'Tele Fisio' }).click();
    await expect(app).toHaveURL(/\/tabs\/tele-fisio$/);
    await app.getByLabel('Motiu').fill("Vull revisar l'exercici del pèndol");
    await app.getByLabel('Franja 1').selectOption({ label: 'Tarda (16–20 h)' });
    await app.getByRole('button', { name: 'Demanar la tele-consulta' }).click();
    await expect(app.getByText('Petició enviada.', { exact: false })).toBeVisible();
    await expect(app.getByRole('article', { name: 'Tele-consulta demanada' })).toContainText(
      'Pendent de confirmar',
    );

    // Backoffice: la confirma per d'aquí a 5 minuts (dins de la finestra per unir-se) amb Meet.
    await physio.getByRole('link', { name: /Tele-consultes/ }).click();
    await expect(physio.getByRole('radio', { name: 'Per confirmar (1)' })).toBeChecked();
    const item = physio.locator('er-tele-item').filter({ hasText: PATIENT.fullName });
    await expect(item).toContainText("Vull revisar l'exercici del pèndol");
    await item.getByRole('button', { name: 'Confirmar', exact: true }).click();
    const when = madridInMinutes(5);
    await item.getByLabel('Data', { exact: true }).fill(when.date);
    await item.getByLabel('Hora', { exact: true }).fill(when.time);
    await item.getByLabel('Enllaç de la videotrucada').fill(MEET);
    await item.getByRole('button', { name: 'Confirmar la tele-consulta' }).click();
    await expect(physio.getByText('Tele-consulta confirmada', { exact: false })).toBeVisible();

    // App: programada i «Unir-se» actiu, amb l'enllaç de Meet.
    await app.reload();
    await waitForSplash(app);
    const scheduled = app.locator('er-tele-card').filter({ hasText: 'Programada' });
    await expect(scheduled).toContainText('Amb Sergi Roca');
    await expect(scheduled).toContainText('Google Meet');
    const join = scheduled.getByRole('link', { name: 'Unir-se' });
    await expect(join).toBeVisible();
    await expect(join).toHaveAttribute('href', MEET);
    await expect(join).not.toHaveAttribute('aria-disabled', 'true');

    // Backoffice: resultat «Completada».
    await physio.getByRole('radio', { name: /Programades/ }).click();
    const programmed = physio.locator('er-tele-item').filter({ hasText: PATIENT.fullName });
    await programmed.getByRole('button', { name: 'Registrar el resultat' }).click();
    await programmed.getByRole('radio', { name: 'Completada' }).check();
    await programmed.getByLabel("Notes (només per a l'equip)").fill('Exercicis revisats per vídeo');
    await programmed.getByRole('button', { name: 'Desar el resultat' }).click();
    await expect(physio.getByText('Resultat desat.')).toBeVisible();
    await physio.getByRole('radio', { name: 'Historial' }).click();
    await expect(
      physio.locator('er-tele-item').filter({ hasText: PATIENT.fullName }),
    ).toContainText('Feta');
  });

  test('7 · the physio ends the last phase, the patient answers the final questionnaire and the plan finishes', async () => {
    await physio.goto(planUrl);
    await expect(physio.getByText('Fase actual', { exact: true })).toBeVisible();
    await physio.getByRole('button', { name: 'Acabar la darrera fase' }).click();
    await expect(physio.getByText('Fase acabada')).toBeVisible();
    await expect(physio.getByRole('heading', { name: 'Qüestionari final' })).toBeVisible();
    await expect(physio.getByText("El pacient encara no l'ha respost.")).toBeVisible();

    // App: el qüestionari final és a l'inici.
    await app.goto(`${URLS.mobile}/tabs/inici`);
    await waitForSplash(app);
    await app.getByRole('link', { name: 'Respondre el qüestionari' }).click();
    await expect(app.getByRole('heading', { name: 'Com ha anat el tractament?' })).toBeVisible();
    await app.getByLabel(/Quant dolor tens ara/).fill('2');
    await app.getByLabel(/activitats del dia a dia/).fill('2');
    await app.getByLabel(/Quant has millorat/).fill('8');
    await app.getByLabel(/satisfacció amb Fisiorecuperación/).fill('9');
    await app
      .getByRole('group', { name: /visites presencials/ })
      .getByRole('button', { name: 'No' })
      .click();
    await app
      .getByRole('group', { name: /altres llocs/ })
      .getByRole('button', { name: 'No' })
      .click();
    await app.getByRole('button', { name: 'Enviar' }).click();
    await expect(app.getByRole('heading', { name: 'Gràcies!' })).toBeVisible();

    // Backoffice: les respostes i la decisió «Tractament finalitzat».
    await physio.reload();
    const final = physio.getByRole('region', { name: 'Qüestionari final' });
    await expect(final).toContainText('Respost el');
    await physio.getByRole('button', { name: 'Tractament finalitzat' }).click();
    await expect(physio.getByText('Decisió desada: Tractament finalitzat')).toBeVisible();
    await expect(
      physio.getByRole('heading', {
        level: 1,
        name: new RegExp(`Pla de tractament de ${PATIENT.fullName}`),
      }),
    ).toContainText('Finalitzat');
    await expect(physio.getByRole('button', { name: 'Acabar la darrera fase' })).toHaveCount(0);
    await expect(physio.getByRole('link', { name: 'Editar el pla' })).toHaveCount(0);
    await expectAccessible(physio, 'el pla després de la decisió');

    // App: el pla surt acabat a l'historial i ja no hi ha qüestionari pendent.
    await app.goto(`${URLS.mobile}/tabs/inici`);
    await waitForSplash(app);
    await expect(app.getByRole('link', { name: 'Respondre el qüestionari' })).toHaveCount(0);
    await app.goto(`${URLS.mobile}/configuracio/historial`);
    await waitForSplash(app);
    const plan = app.getByRole('article', { name: TREATMENT });
    await expect(plan).toContainText('Acabat');
    await expect(plan).toContainText('Tractament acabat');
    await expect(plan).toContainText('Qüestionari final respost');
  });
});
