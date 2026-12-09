import { readFile } from 'node:fs/promises';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import { expectAccessible, loginProfessional, tokenFromMailbox, uniqueEmail } from './support';

/**
 * Fase 8 · Backoffice complet. Criteris d'acceptació: el dashboard mostra l'adherència i el SLA amb les
 * dades del seed, i l'exportació no conté identificadors directes. Usuaris del seed: admin2 (Gestió
 * Fisiorecuperación) i l'editora de contingut (Núria Camps), que només fa servir aquest spec. Les passes van en
 * sèrie: cada professional dona d'alta el TOTP una sola vegada.
 */

test.describe('Fase 8: backoffice complet', () => {
  test.describe.configure({ mode: 'serial', retries: 0 });
  test.slow();

  let admin: Page | undefined;
  let editor: Page | undefined;

  const open = async (page: Page, path: string) => {
    await page.goto(`${URLS.backoffice}${path}`);
  };

  async function loginAdmin(browser: Browser): Promise<Page> {
    admin ??= await loginProfessional(browser, 'admin2@erehab.test', { toPatients: false });
    return admin;
  }

  test.afterAll(async () => {
    await admin?.context().close();
    await editor?.context().close();
  });

  test('the inbox shows the SLA light and the dashboard the seed adherence and SLA', async ({
    browser,
  }) => {
    const page = await loginAdmin(browser);
    await expect(page).toHaveURL(/\/inici$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Safata de treball' })).toBeVisible();
    // La pregunta d'Anna de fa unes 26 h sense resposta: semàfor ambre (amb text, no només color).
    const anna = page.getByTestId('inbox-conversation').filter({ hasText: 'Anna Puig' });
    await expect(anna).toHaveAttribute('data-sla', 'AMBER');
    await expect(anna).toContainText('Ambre');
    // La petició de tele-consulta de Pau (el qüestionari final el respon l'spec de plans, en paral·lel).
    await expect(page.getByTestId('inbox-tele').filter({ hasText: 'Pau Vila' })).toBeVisible();
    // Resum de mètriques per a l'administració.
    const summary = page.getByTestId('inbox-metrics');
    await expect(summary.getByTestId('metric-adherence')).toHaveText(/\d+(,\d)?\s%/);
    await expect(summary.getByTestId('metric-sla')).toHaveText(/\d+(,\d)?\s%/);
    await expectAccessible(page, 'la safata de treball');

    await summary.getByRole('link', { name: 'Veure totes les mètriques' }).click();
    await expect(page).toHaveURL(/\/metriques$/);
    await expect(page.getByTestId('metrics-scope')).toContainText('tots els pacients');
    // Seed: Anna i Nil tenen sessions fetes i perdudes; una resposta del xat de Nil va fora del SLA.
    await expect(page.getByTestId('metric-adherence')).toHaveText(/\d+(,\d)?\s%/);
    await expect(page.getByTestId('metric-sla')).toHaveText(/\d+(,\d)?\s%/);
    await expect(page.getByTestId('metric-sla')).not.toHaveText(/^100\s%$/);
    await expect(page.getByTestId('metric-response')).toHaveText(/\d+\s(min|h)/);
    // La gràfica té la taula alternativa dins d'un <details>.
    await page.getByText('Veure les dades en una taula').click();
    await expect(
      page.getByRole('table', { name: 'Sessions fetes i perdudes per dia' }),
    ).toBeVisible();
    await page.getByRole('radio', { name: 'Últims 7 dies' }).click();
    await expect(page.getByRole('radio', { name: 'Últims 7 dies' })).toBeChecked();
    await expect(page.getByRole('status').filter({ hasText: '(7 dies)' })).toBeVisible();
    await expectAccessible(page, 'les mètriques');
  });
  test('a clinical assessment of Anna updates the comparison', async ({ browser }) => {
    const page = await loginAdmin(browser);
    await open(page, '/pacients');
    await page.getByRole('link', { name: 'Anna Puig' }).click();
    await expect(page.getByRole('table', { name: 'Historial de lesions' })).toBeVisible();
    // Seed: inicial i de seguiment (el dolor baixa de 7 a 4).
    const comparison = page.getByTestId('assessment-comparison');
    const painRow = () =>
      comparison
        .getByRole('row')
        .filter({ has: page.getByRole('rowheader', { name: 'Dolor', exact: true }) });
    await expect(painRow()).toContainText('Millora');
    await expectAccessible(page, 'la fitxa del pacient');

    await page.getByRole('link', { name: 'Nova valoració' }).click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'Nova valoració clínica per a Anna Puig' }),
    ).toBeVisible();
    await page.getByRole('combobox', { name: 'Tipus de valoració' }).click();
    await page.getByRole('option', { name: 'Final', exact: true }).click();
    await expect(page.getByTestId('assessment-final')).toBeVisible();
    await page.getByRole('button', { name: 'Afegir una mesura articular' }).click();
    const rom = page.getByRole('group', { name: 'Mesura articular 1' });
    await rom.getByLabel('Articulació').fill('Genoll');
    await rom.getByLabel('Moviment').fill('Flexió');
    await rom.getByRole('combobox', { name: 'Costat' }).click();
    await page.getByRole('option', { name: 'Dret', exact: true }).click();
    await rom.getByLabel('Graus').fill('125');
    await page.getByRole('combobox', { name: 'Dolor de la lesió' }).click();
    await page.getByRole('option', { name: '2', exact: true }).click();
    await page.getByRole('combobox', { name: 'Satisfacció' }).click();
    await page.getByRole('option', { name: '9', exact: true }).click();
    await expectAccessible(page, 'el formulari de valoració clínica');
    await page.getByTestId('assessment-save').click();

    await expect(page).toHaveURL(/\/pacients\/[0-9a-f-]+$/);
    await expect(comparison).toContainText('final');
    await expect(painRow()).toContainText('2');
    await expect(painRow()).toContainText('Millora');
  });

  test('the administration signs up a physio, blocks and unblocks, and exports without identifiers', async ({
    browser,
    request,
  }) => {
    const page = await loginAdmin(browser);
    await open(page, '/administracio/usuaris');
    await expect(page.getByTestId('users-table')).toContainText('Marta Riera');
    await page.getByRole('button', { name: "Donar d'alta un professional" }).click();
    const form = page.locator('er-professional-form');
    const email = uniqueEmail('rita.fisio');
    await form.getByLabel('Nom complet').fill('Rita Nova');
    await form.getByLabel('Email').fill(email);
    await form.getByRole('combobox', { name: 'Rol' }).click();
    await page.getByRole('option', { name: 'Fisioterapeuta', exact: true }).click();
    await form.getByLabel('Número de col·legiat').fill('DEMO-0099');
    await form.getByRole('button', { name: "Donar d'alta" }).click();
    await expect(
      page.getByRole('status').filter({ hasText: "S'ha donat d'alta Rita Nova" }),
    ).toBeVisible();
    // Correu de benvinguda amb l'enllaç per triar la contrasenya.
    await tokenFromMailbox(request, email, '/restablir-contrasenya');

    const row = page.locator(`[data-user="${email}"]`);
    await row.getByRole('button', { name: 'Bloquejar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Bloquejar' }).click();
    await expect(row).toContainText('Bloquejat');
    await row.getByRole('button', { name: 'Desbloquejar' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Desbloquejar' }).click();
    await expect(row).toContainText('Actiu');
    await expectAccessible(page, 'els usuaris');

    await open(page, '/estudi');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Estudi i exportació' }),
    ).toBeVisible();
    await expectAccessible(page, "l'estudi");
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByTestId('export-csv').click(),
    ]);
    const csv = await readFile((await download.path())!, 'utf8');
    expect(csv.split(/\r?\n/)[0]).toContain('pseudonym,group,age_band');
    expect(csv).toMatch(/P-[0-9A-F]{12}/);
    for (const identifier of [
      'Anna Puig',
      'Pau Vila',
      'Nil Soler',
      'Clara Vidal',
      'Marta Riera',
      '@erehab.test',
      '@example.test',
    ]) {
      expect(csv, `l'exportació no conté «${identifier}»`).not.toContain(identifier);
    }
  });

  test('the other administration pages pass axe', async ({ browser }) => {
    const page = await loginAdmin(browser);
    for (const [path, name] of [
      ['/administracio/textos-legals', 'els textos legals'],
      ['/administracio/ajustos', 'els ajustos'],
      ['/administracio/auditoria', "l'auditoria"],
      ['/drets', 'les sol·licituds de drets'],
    ] as const) {
      await open(page, path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await expectAccessible(page, name);
    }
  });

  test('the administration manages the shared quick replies and the chat inserts them (ADR-084)', async ({
    browser,
  }) => {
    const page = await loginAdmin(browser);
    await open(page, '/administracio/respostes-rapides');
    await expect(page.getByRole('heading', { level: 1, name: 'Respostes ràpides' })).toBeVisible();
    const list = page.getByRole('list', { name: 'Respostes ràpides compartides' });
    // Les del seed, en els tres idiomes.
    await expect(list.getByRole('listitem').filter({ hasText: 'Benvinguda' })).toContainText(
      'Idiomes: Català, Castellano, English',
    );
    await expectAccessible(page, 'les respostes ràpides');

    // Una de nova, en català i en castellà.
    await page.getByTestId('quick-reply-title-ca').fill('Seguiment setmanal');
    await page
      .getByTestId('quick-reply-body-ca')
      .fill('Com han anat els exercicis aquesta setmana?');
    await page.getByRole('tab', { name: 'Castellà' }).click();
    await page.getByTestId('quick-reply-title-es').fill('Seguimiento semanal');
    await page.getByTestId('quick-reply-body-es').fill('¿Cómo han ido los ejercicios esta semana?');
    await page.getByRole('button', { name: 'Afegir la resposta' }).click();
    const row = list.getByRole('listitem').filter({ hasText: 'Seguiment setmanal' });
    await expect(row).toContainText('Idiomes: Català, Castellano');

    // S'edita per afegir-hi l'anglès; el focus va al formulari.
    await row.getByRole('button', { name: 'Editar «Seguiment setmanal»' }).click();
    await expect(
      page.getByRole('heading', { level: 2, name: 'Editar «Seguiment setmanal»' }),
    ).toBeFocused();
    await page.getByRole('tab', { name: 'Anglès' }).click();
    await page.getByTestId('quick-reply-title-en').fill('Weekly follow-up');
    await page.getByTestId('quick-reply-body-en').fill('How did the exercises go this week?');
    await page.getByRole('button', { name: 'Desar els canvis' }).click();
    await expect(row).toContainText('Idiomes: Català, Castellano, English');

    // Al xat d'Anna, que fa servir l'app en català, s'insereix la versió catalana.
    await open(page, '/xat');
    await page.getByRole('link', { name: /Anna Puig/ }).click();
    await page.getByRole('button', { name: 'Respostes ràpides' }).click();
    await page.getByRole('menuitem', { name: 'Seguiment setmanal' }).click();
    await expect(page.getByRole('textbox', { name: 'Missatge' })).toHaveValue(
      'Com han anat els exercicis aquesta setmana?',
    );

    // S'esborra amb confirmació.
    await open(page, '/administracio/respostes-rapides');
    await row.getByRole('button', { name: 'Esborrar «Seguiment setmanal»' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toContainText('Esborrar «Seguiment setmanal»');
    await dialog.getByRole('button', { name: 'Esborrar' }).click();
    await expect(row).toHaveCount(0);
  });

  test('the editor creates an exercise, the administration validates it and the editor publishes it', async ({
    browser,
    request,
  }) => {
    editor = await loginProfessional(browser, 'editor@erehab.test', { toPatients: false });
    // L'editora de contingut només veu el catàleg.
    await expect(editor).toHaveURL(/\/cataleg$/);
    await expect(editor.getByRole('link', { name: 'Pacients', exact: true })).toHaveCount(0);
    await expectAccessible(editor, 'el catàleg');

    await editor.getByTestId('catalog-new-exercise').click();
    const title = `Exercici de prova ${Date.now()}`;
    await editor.getByTestId('exercise-title-ca').fill(title);
    await editor
      .getByTestId('exercise-description-ca')
      .fill('Contingut de demostració — pendent de validació professional.');
    await editor.getByTestId('exercise-save').click();
    await expect(editor).toHaveURL(/\/cataleg\/exercicis\/[0-9a-f-]+$/);
    const id = editor.url().split('/').at(-1)!;
    await expect(editor.getByTestId('editorial-status')).toContainText('Esborrany');

    // Vídeo WebM i subtítols (ADR-083): l'avís dels iPhone antics i un fitxer .vtt per idioma.
    await editor.getByRole('radio', { name: 'Vídeo pujat' }).check();
    await editor.getByTestId('exercise-video-file').setInputFiles({
      name: 'exercici.webm',
      mimeType: 'video/webm',
      buffer: Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)]),
    });
    await expect(editor.getByTestId('exercise-webm-notice')).toContainText('iOS anterior al 17.4');
    await editor.getByTestId('exercise-subtitle-file-ca').setInputFiles({
      name: 'exercici-ca.vtt',
      mimeType: 'text/vtt',
      buffer: Buffer.from('WEBVTT\n\n00:00.000 --> 00:02.000\nDoblega el genoll\n'),
    });
    await expect(editor.getByTestId('exercise-subtitle-ca')).toContainText('Pujats');
    await expect(editor.getByTestId('exercise-subtitle-es')).toContainText('Sense subtítols');
    await editor.getByTestId('exercise-save').click();
    await expect(editor.getByText('S’han guardat els canvis.')).toBeVisible();
    // Desats: després de recarregar, els subtítols i l'avís hi continuen.
    await editor.reload();
    await expect(editor.getByTestId('exercise-subtitle-ca')).toContainText('Pujats');
    await expect(editor.getByTestId('exercise-webm-notice')).toBeVisible();
    await expect(
      editor.locator('[data-testid="exercise-video-preview"] track[srclang="ca"]'),
    ).toHaveAttribute('src', /^blob:/);
    await expectAccessible(editor, "la fitxa d'un exercici");
    await editor.getByTestId('editorial-submit').click();
    await expect(editor.getByTestId('editorial-status')).toContainText('En revisió');
    // L'autora no pot validar el seu propi contingut.
    await expect(editor.getByTestId('editorial-validate')).toHaveCount(0);

    const page = await loginAdmin(browser);
    await open(page, `/cataleg/exercicis/${id}`);
    await expect(page.getByTestId('editorial-status')).toContainText('En revisió');
    await page.getByTestId('editorial-validate').click();
    await expect(page.getByTestId('editorial-status')).toContainText('Validat');

    await editor.reload();
    await expect(editor.getByTestId('editorial-status')).toContainText('Validat');
    await editor.getByTestId('editorial-publish').click();
    await expect(editor.getByTestId('editorial-status')).toContainText('Publicat');
    // La app el llegeix del catàleg públic, que només serveix el contingut publicat.
    const published = await request.get(`${URLS.api}/catalog/exercises/${id}`);
    expect(published.ok()).toBe(true);
    expect(((await published.json()) as { title: string }).title).toBe(title);

    await open(page, '/questionaris');
    await expect(page.getByTestId('questionnaire-current')).toBeVisible();
    await expectAccessible(page, 'els qüestionaris');
  });

  test('the back office in Spanish', async ({ browser }) => {
    const page = await loginAdmin(browser);
    await open(page, '/inici');
    await page.getByTestId('language-menu').click();
    await page.getByRole('menuitem', { name: 'Castellano' }).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.getByRole('link', { name: 'Pacientes', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Métricas', exact: true }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Métricas' })).toBeVisible();
    await expect(page).toHaveTitle('Métricas · Fisiorecuperación · Backoffice');
    await expectAccessible(page, 'las métricas en castellano');
    // Es queda al navegador i al compte: en tornar a carregar, també en castellà.
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'Métricas' })).toBeVisible();
  });
});
