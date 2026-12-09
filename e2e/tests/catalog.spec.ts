import { expect, type Page, test } from '@playwright/test';
import { URLS } from '../playwright.config';
import { expectAccessible, skipOnboarding, waitForSplash } from './support';

async function openExercises(page: Page): Promise<void> {
  await page.goto(`${URLS.mobile}/tabs/exercicis`);
  await waitForSplash(page);
}

test.describe('App de pacient: catàleg (RF-04 a RF-07)', () => {
  test.use({ viewport: { width: 412, height: 915 }, hasTouch: true });

  test.beforeEach(async ({ page }) => {
    await skipOnboarding(page);
  });

  test('body map → zone → treatments → session with video, previous/next and description', async ({
    page,
  }) => {
    await openExercises(page);
    await expect(
      page.locator('ion-title').filter({ hasText: 'Selecciona una zona' }),
    ).toBeVisible();
    await expectAccessible(page, 'el mapa corporal');

    // Les zones de darrere (Cervicals, Lumbar) són a l'altra vista.
    // Clic al host del web component: el botó intern del shadow DOM no rep el clic directament.
    await page.locator('ion-segment-button', { hasText: 'Darrere' }).click();
    await expect(page.getByRole('tab', { name: 'Darrere' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await expect(page.getByRole('button', { name: 'Cervicals' })).toBeVisible();
    await page.locator('ion-segment-button', { hasText: 'Davant' }).click();

    await page.getByRole('button', { name: 'Genoll' }).click();
    await expect(page).toHaveURL(/\/tabs\/exercicis\/zona\/genoll$/);
    await expect(page.getByRole('heading', { name: 'Pròtesi de genoll' })).toBeVisible();
    const phase1 = page.getByRole('link', { name: /pròtesi de genoll \(Fase 1\)/ });
    await expect(phase1).toBeVisible();
    await expect(page.getByRole('link', { name: /pròtesi de genoll \(Fase 2\)/ })).toBeVisible();
    // El contingut no publicat no surt mai a l'app.
    await expect(page.getByText('Lligament encreuat anterior')).toHaveCount(0);
    await expectAccessible(page, 'els tractaments');

    await phase1.click();
    await expect(page).toHaveURL(/\/tabs\/exercicis\/tractament\//);
    const title = page.getByTestId('exercise-title');
    await expect(title).toHaveText('Contracció isomètrica del quàdriceps');

    // El vídeo de demostració es carrega a través del proxy amb una URL signada.
    const video = page.locator('er-video-player video');
    await expect(video).toHaveAttribute('src', /\/api\/media\/.+sig=/);
    await expect
      .poll(() => video.evaluate((el: HTMLVideoElement) => el.readyState))
      .toBeGreaterThanOrEqual(1);
    // Subtítols de tots els idiomes, com a blob: local, i visibles en el de l'app (ADR-083).
    const tracks = video.locator('track');
    await expect(tracks).toHaveCount(3);
    await expect(video.locator('track[srclang="ca"]')).toHaveAttribute('src', /^blob:/);
    await expect
      .poll(() =>
        video.evaluate((el: HTMLVideoElement) =>
          Array.from(el.textTracks).map((t) => `${t.language}:${t.mode}`),
        ),
      )
      .toEqual(['ca:showing', 'es:disabled', 'en:disabled']);

    await page.getByRole('button', { name: 'Següent' }).click();
    await expect(title).toHaveText('Lliscament del taló');
    await page.getByRole('button', { name: 'Anterior' }).click();
    await expect(title).toHaveText('Contracció isomètrica del quàdriceps');
    await expect(page.getByRole('button', { name: 'Anterior' })).toBeDisabled();

    await page.getByRole('button', { name: 'Veure descripció' }).click();
    const description = page.getByRole('region', { name: "Descripció de l'exercici" });
    await expect(description).toContainText('Sèries');
    await expect(description).toContainText('Contingut de demostració');
    await expect(description).toContainText("no substitueix l'atenció personalitzada");
    await expectAccessible(page, 'la sessió amb la descripció oberta');

    await page.getByRole('button', { name: 'Marcar com a fet' }).click();
    await expect(page.getByRole('button', { name: 'Fet ✓' })).toBeVisible();
    await page.getByRole('button', { name: /^3\. / }).click();
    await expect(title).toHaveText('Elevació de la cama estirada');

    await page.getByRole('button', { name: 'Finalitzar sessió' }).click();
    await expect(page).toHaveURL(/\/tabs\/exercicis\/zona\/genoll$/);
  });

  test('says so when the video cannot be played, instead of a broken player', async ({ page }) => {
    // El vídeo arriba fet malbé (com un WebM en un iPhone amb iOS anterior al 17.4).
    await page.route('**/media/**', async (route) => {
      if (route.request().resourceType() !== 'media') return route.continue();
      await route.fulfill({ status: 200, contentType: 'video/webm', body: 'no és un vídeo' });
    });
    await openExercises(page);
    await page.getByRole('button', { name: 'Genoll' }).click();
    await page.getByRole('link', { name: /pròtesi de genoll \(Fase 1\)/ }).click();
    const failure = page.getByTestId('video-failure');
    await expect(failure).toBeVisible();
    await expect(failure).toHaveAttribute('role', 'img');
    await expect(failure).toContainText('Segueix la descripció de l’exercici');
    await expect(page.locator('er-video-player video')).toHaveCount(0);
    await expectAccessible(page, 'el vídeo que no es pot reproduir');
  });

  test('searches without accents and lists the zones as an accessible alternative', async ({
    page,
  }) => {
    await openExercises(page);
    const search = page.getByRole('searchbox', { name: 'Buscar per llistat' });

    await search.click();
    const zones = page.getByRole('navigation', { name: 'Zones' });
    await expect(zones.getByRole('link')).toHaveCount(9);
    await expectAccessible(page, 'la llista de zones');

    await search.fill('protesi');
    await expect(page.getByRole('heading', { name: 'Tractaments' })).toBeVisible();
    await expect(page.getByRole('link', { name: /pròtesi de genoll \(Fase 1\)/ })).toBeVisible();
    await expect(page.getByRole('link', { name: /pròtesi de maluc/ })).toBeVisible();

    await search.fill('talo');
    await page.getByRole('link', { name: 'Lliscament del taló' }).click();
    await expect(page.getByTestId('exercise-title')).toHaveText('Lliscament del taló');
  });
});
