/**
 * Imatges d'origen de les icones i el splash natius (ADR-070), a partir del logo (`public/icon.svg`).
 * Les renderitza Chromium (Playwright, del paquet e2e) i després `capacitor-assets` en genera totes les
 * mides per a Android i iOS:
 *
 *   pnpm --filter @e-rehab/mobile assets
 *
 * Fitxers a `resources/`: icon-only, icon-foreground i icon-background (icona adaptativa d'Android),
 * splash i splash-dark.
 */
import { mkdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(appDir, '..', '..', 'e2e', 'package.json'));
const { chromium } = require('@playwright/test');

const svg = readFileSync(join(appDir, 'public', 'icon.svg'), 'utf8');
// El motiu (la columna) sense el fons: el grup `<g>` de l'SVG de l'app.
const motif = /<g[\s\S]*<\/g>/.exec(svg)[0];
const GRADIENT = `<linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
  <stop offset="0" stop-color="#1E88E5"/><stop offset="1" stop-color="#0D47A1"/></linearGradient>`;

/** El motiu ocupa `scale` de l'alçada (viewBox 512), centrat. */
function motifAt(scale) {
  // Al viewBox original, el motiu fa 160 × 2,6 = 416 px d'alt i comença a y = 48.
  const factor = scale / (416 / 512);
  const offset = (512 - 512 * factor) / 2;
  return `<g transform="translate(${offset} ${offset}) scale(${factor})">${motif}</g>`;
}

const images = [
  // iOS: icona sencera (el sistema hi aplica la màscara arrodonida).
  {
    name: 'icon-only.png',
    size: 1024,
    body: `<defs>${GRADIENT}</defs><rect width="512" height="512" fill="url(#bg)"/>${motifAt(0.7)}`,
  },
  // Android: primer pla dins de la zona segura (66 %) i fons.
  { name: 'icon-foreground.png', size: 1024, transparent: true, body: motifAt(0.5) },
  {
    name: 'icon-background.png',
    size: 1024,
    body: `<defs>${GRADIENT}</defs><rect width="512" height="512" fill="url(#bg)"/>`,
  },
  {
    name: 'splash.png',
    size: 2732,
    body: `<defs>${GRADIENT}</defs><rect width="512" height="512" fill="url(#bg)"/>${motifAt(0.22)}`,
  },
  {
    name: 'splash-dark.png',
    size: 2732,
    body: `<rect width="512" height="512" fill="#0B1220"/>${motifAt(0.22)}`,
  },
];

const out = join(appDir, 'resources');
mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
try {
  for (const image of images) {
    const page = await browser.newPage({
      viewport: { width: image.size, height: image.size },
      deviceScaleFactor: 1,
    });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="${image.size}" height="${image.size}">${image.body}</svg>
      </body></html>`,
    );
    await page.screenshot({
      path: join(out, image.name),
      omitBackground: Boolean(image.transparent),
    });
    await page.close();
    process.stdout.write(`resources/${image.name}\n`);
  }
} finally {
  await browser.close();
}
