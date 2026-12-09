import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, type Browser, expect, type Page } from '@playwright/test';
import { Secret, TOTP } from 'otpauth';
import { URLS } from '../playwright.config';

/** Contrasenya de desenvolupament dels usuaris del seed (apps/api/prisma/seed.ts). */
export const SEED_PASSWORD = 'erehab-dev-2026';

export const uniqueEmail = (name: string): string =>
  `${name}+${Date.now()}${Math.floor(Math.random() * 1000)}@example.test`;

export const yearsAgo = (years: number, monthDay = '03-14'): string =>
  `${new Date().getUTCFullYear() - years}-${monthDay}`;

/** L'onboarding només surt el primer cop: als tests que no el proven, ja s'ha vist. */
export async function skipOnboarding(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem('er.onboarding.done', '1'));
}

/** Token de l'últim enllaç enviat a `to` cap a `path` (bústia de desenvolupament, ADR-019). */
export async function tokenFromMailbox(
  request: APIRequestContext,
  to: string,
  path: string,
): Promise<string> {
  let token: string | undefined;
  await expect
    .poll(async () => {
      const res = await request.get(`${URLS.api}/dev/mailbox?to=${encodeURIComponent(to)}`);
      const mails = (await res.json()) as { text: string }[];
      for (const mail of mails) {
        token = mail.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`))?.[1];
        if (token) return true;
      }
      return false;
    })
    .toBe(true);
  return token!;
}

/** Omple un ion-input pel nom accessible de la seva etiqueta. */
export async function fillIon(page: Page, label: string | RegExp, value: string): Promise<void> {
  await page.getByLabel(label).first().fill(value);
}

/** L'splash (RF-01) es mostra en obrir l'app i desapareix tot sol. */
export async function waitForSplash(page: Page): Promise<void> {
  await expect(page.locator('er-splash .splash')).toHaveCount(0);
}

/**
 * Sense violacions d'accessibilitat greus o crítiques (WCAG 2.1 AA). S'espera que acabin
 * les animacions (les transicions d'Ionic animen l'opacitat i donarien falsos errors de contrast) i
 * l'efecte d'ona dels botons d'Ionic en tocar-los (aclareix el fons uns instants).
 */
export async function expectAccessible(page: Page, context: string): Promise<void> {
  // Cada anàlisi comença a comptar el temps quiet de nou (la SPA conserva la finestra entre pantalles).
  await page.evaluate(() => {
    delete (window as unknown as { erBusyAt?: number }).erBusyAt;
  });
  await page.waitForFunction(() => {
    // `document.getAnimations()` no inclou les de dins d'una ombra (p. ex., l'ion-toast que apareix o
    // desapareix): es recorren totes les arrels. axe analitzaria colors a mig fondre.
    const roots: (Document | ShadowRoot)[] = [document];
    // L'iterador d'un array també visita els elements afegits durant el recorregut (ombres niades).
    for (const root of roots) {
      for (const element of Array.from(root.querySelectorAll('*'))) {
        if (element.shadowRoot) roots.push(element.shadowRoot);
      }
    }
    const animating = roots.some((root) =>
      root.getAnimations().some((animation) => animation.playState === 'running'),
    );
    // L'ona és dins de l'ion-ripple-effect, sovint dins de l'ombra del botó (ion-button, ion-item…).
    const rippling = roots.some((root) =>
      Array.from(root.querySelectorAll('ion-ripple-effect')).some((ripple) =>
        ripple.shadowRoot?.querySelector('.ripple-effect'),
      ),
    );
    // Quiet durant 250 ms: també cobreix una animació que s'acaba de crear però encara no ha començat.
    const state = window as unknown as { erBusyAt?: number };
    const now = performance.now();
    if (animating || rippling || state.erBusyAt === undefined) {
      state.erBusyAt = now;
      return false;
    }
    return now - state.erBusyAt >= 250;
  });
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  const serious = results.violations
    .filter((v) => v.impact === 'serious' || v.impact === 'critical')
    .map((v) => {
      // Amb el detall (p. ex., els colors i el contrast) per poder-ho corregir des del log de la CI.
      const nodes = v.nodes.map(
        (n) => `${n.target.join(' ')} (${n.failureSummary?.split('\n').at(-1)?.trim()})`,
      );
      return `${v.id}: ${nodes.join(', ')}`;
    });
  expect(serious, `violacions d'accessibilitat a ${context}`).toEqual([]);
}

/** Data local de Madrid (AAAA-MM-DD), amb un desplaçament en dies. */
export function madridDate(offsetDays = 0): string {
  const date = new Date(Date.now() + offsetDays * 86_400_000);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** Data i hora de Madrid d'aquí a uns minuts (el que escriu el professional als formularis). */
export function madridInMinutes(minutes: number): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Europe/Madrid',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(Date.now() + minutes * 60_000));
  const part = (type: string) => parts.find((p) => p.type === type)!.value;
  return {
    date: `${part('year')}-${part('month')}-${part('day')}`,
    time: `${part('hour')}:${part('minute')}`,
  };
}

/** Omple el formulari d'inici de sessió de l'app i l'envia (sense esperar el resultat). */
export async function submitAppLogin(
  page: Page,
  email: string,
  password = SEED_PASSWORD,
): Promise<void> {
  await page.goto(`${URLS.mobile}/login`);
  await waitForSplash(page);
  await fillIon(page, 'Email', email);
  await fillIon(page, 'Contrasenya', password);
  await page.getByRole('button', { name: 'Iniciar sessió', exact: true }).click();
}

/** Inici de sessió a l'app (per defecte, amb la contrasenya dels usuaris del seed). */
export async function loginInApp(
  page: Page,
  email: string,
  password = SEED_PASSWORD,
): Promise<void> {
  await skipOnboarding(page);
  await submitAppLogin(page, email, password);
  await expect(page).toHaveURL(/\/tabs\/inici$/);
}

/** Consentiments obligatoris del registre (RF-02, RF-LEG-1). */
export const REQUIRED_CONSENTS = ['INFORMED', 'TERMS', 'PRIVACY', 'HEALTH_DATA'] as const;

/** Pacient nou per registrar a l'app. */
export interface NewPatient {
  fullName: string;
  email: string;
  password?: string;
  /** AAAA-MM-DD (per defecte, un adult de 40 anys). */
  birthDate?: string;
}

/** Primer pas del registre a l'app (dades personals), fins a «Continuar». */
export async function fillRegistration(page: Page, patient: NewPatient): Promise<void> {
  await page.goto(`${URLS.mobile}/registre`);
  await fillIon(page, 'Nom i cognoms', patient.fullName);
  await fillIon(page, 'Email', patient.email);
  await fillIon(page, 'Data de naixement', patient.birthDate ?? yearsAgo(40));
  await fillIon(page, 'Contrasenya', patient.password ?? SEED_PASSWORD);
}

/** Marca les quatre caselles obligatòries (sense marcar per defecte). */
export async function acceptRequiredConsents(page: Page): Promise<void> {
  for (const type of REQUIRED_CONSENTS) {
    await page.locator(`ion-checkbox[data-consent="${type}"]`).click();
  }
}

/** Obre l'enllaç de confirmació del correu que ha rebut `email`. */
export async function confirmEmailInApp(
  page: Page,
  request: APIRequestContext,
  email: string,
): Promise<void> {
  const token = await tokenFromMailbox(request, email, '/verificar-email');
  await page.goto(`${URLS.mobile}/verificar-email?token=${token}`);
  await expect(page.getByRole('heading', { name: 'Correu confirmat' })).toBeVisible();
}

/**
 * Registre complet d'un adult a l'app (RF-02): dades, consentiments obligatoris i confirmació del
 * correu. No inicia la sessió.
 */
export async function registerInApp(
  page: Page,
  request: APIRequestContext,
  patient: NewPatient,
): Promise<void> {
  await fillRegistration(page, patient);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await acceptRequiredConsents(page);
  await page.getByRole('button', { name: 'Crear el compte' }).click();
  await expect(page.getByRole('heading', { name: 'Revisa el teu correu' })).toBeVisible();
  await confirmEmailInApp(page, request, patient.email);
}

/** Capçalera que l'API demana a les peticions del navegador (protecció CSRF). */
export const API_HEADERS = { 'X-Requested-With': 'e-rehab' } as const;

/**
 * Registre i confirmació per l'API (més ràpid que la pantalla, que ja proven `identity` i
 * `critical-flow`). Amb `analytics`, també el consentiment opcional d'analítica (ADR-073); amb
 * `verify: false`, el correu queda sense confirmar.
 */
export async function registerPatient(
  request: APIRequestContext,
  patient: NewPatient,
  options: { analytics?: boolean; locale?: 'ca' | 'es' | 'en'; verify?: boolean } = {},
): Promise<void> {
  const headers = API_HEADERS;
  const docs = (await (await request.get(`${URLS.api}/legal?locale=ca`)).json()) as {
    id: string;
    type: string;
  }[];
  const doc = (type: string) => docs.find((d) => d.type === type)!.id;
  const res = await request.post(`${URLS.api}/auth/register`, {
    headers,
    data: {
      email: patient.email,
      password: patient.password ?? SEED_PASSWORD,
      fullName: patient.fullName,
      birthDate: patient.birthDate ?? yearsAgo(33),
      locale: options.locale ?? 'ca',
      consents: [
        { type: 'INFORMED', granted: true, documentId: doc('INFORMED_CONSENT') },
        { type: 'TERMS', granted: true, documentId: doc('TERMS') },
        { type: 'PRIVACY', granted: true, documentId: doc('PRIVACY') },
        { type: 'HEALTH_DATA', granted: true, documentId: doc('HEALTH_DATA') },
        { type: 'ANALYTICS', granted: options.analytics ?? false },
        { type: 'MARKETING', granted: false },
      ],
    },
  });
  expect(res.status()).toBeLessThan(300);
  if (options.verify === false) return;
  const token = await tokenFromMailbox(request, patient.email, '/verificar-email');
  const verified = await request.post(`${URLS.api}/auth/verify-email`, {
    headers,
    data: { token },
  });
  expect(verified.status()).toBeLessThan(300);
}

/** Inici de sessió d'un pacient per l'API: la capçalera `Authorization` per a les crides següents. */
export async function patientAuthorization(
  request: APIRequestContext,
  email: string,
  password = SEED_PASSWORD,
): Promise<{ Authorization: string; 'X-Requested-With': string }> {
  const res = await request.post(`${URLS.api}/auth/login`, {
    headers: API_HEADERS,
    data: { email, password },
  });
  expect(res.status()).toBe(200);
  const { accessToken } = (await res.json()) as { accessToken: string };
  return { ...API_HEADERS, Authorization: `Bearer ${accessToken}` };
}

/** Codi TOTP d'un pas de temps concret (per defecte, l'actual). */
export function totpCode(secret: string, timestamp = Date.now()): string {
  return new TOTP({ secret: Secret.fromBase32(secret) }).generate({ timestamp });
}

/** Correu i contrasenya al backoffice, fins a la pantalla del segon factor. */
export async function submitProfessionalLogin(page: Page, email: string): Promise<void> {
  await page.goto(`${URLS.backoffice}/login`);
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Contrasenya').fill(SEED_PASSWORD);
  await page.getByRole('button', { name: 'Continuar' }).click();
}

/**
 * Primer accés d'un professional del seed al backoffice: alta del TOTP. Cada professional només es fa
 * servir en un spec (fisio1: identity, fisio2: plans, admin: chat, fisio3: teleconsultation, fisio4:
 * offline, admin2 i editor: backoffice, admin3 i fisio5: critical-flow, admin4: accessibility), perquè
 * l'alta es fa una vegada. Context propi: sessió independent de la del pacient (i axe el necessita per
 * analitzar la pàgina). Entra a la safata de treball (o, l'editor, al catàleg) i, si no es diu el
 * contrari, va a la llista de pacients.
 */
export async function loginProfessional(
  browser: Browser,
  email: string,
  options: { toPatients?: boolean } = {},
): Promise<Page> {
  const context = await browser.newContext();
  const page = await context.newPage();
  await submitProfessionalLogin(page, email);
  await expect(page.getByRole('heading', { name: 'Activa el segon factor' })).toBeVisible();
  const secret = (await page.getByTestId('totp-secret').textContent())!.replace(/\s/g, '');
  await page.getByLabel('Codi').fill(totpCode(secret));
  await page.getByRole('button', { name: 'Verificar' }).click();
  await page.getByRole('button', { name: 'Els he desat' }).click();
  await expect(page).toHaveURL(/\/(inici|cataleg)$/);
  if (options.toPatients ?? true) {
    await page.getByRole('link', { name: 'Pacients', exact: true }).click();
    await expect(page).toHaveURL(/\/pacients$/);
  }
  return page;
}

/**
 * Sense desplaçament horitzontal (WCAG 1.4.10): ni la pàgina ni el contingut desplaçable de la pantalla
 * visible (a l'app, l'`ion-content` de la pàgina activa, que té el seu propi desplaçament).
 */
export async function expectNoHorizontalScroll(page: Page, context: string): Promise<void> {
  const overflow = await page.evaluate(() => {
    const found: string[] = [];
    // Per poder-ho corregir des del log: els elements més interns que surten per la dreta de `right`.
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${Array.from(el.classList)
        .slice(0, 2)
        .map((c) => `.${c}`)
        .join('')}`;
    const culprits = (root: Element, right: number) => {
      const outside = Array.from(root.querySelectorAll('*')).filter(
        (el) => el.getBoundingClientRect().right > right + 1,
      );
      return outside
        .filter((el) => !outside.some((o) => o !== el && el.contains(o)))
        .slice(0, 5)
        .map(describe)
        .join(', ');
    };
    if (document.documentElement.scrollWidth > window.innerWidth + 1) {
      found.push(
        `document (${document.documentElement.scrollWidth}px: ${culprits(document.body, window.innerWidth)})`,
      );
    }
    for (const content of Array.from(document.querySelectorAll('ion-content'))) {
      // Ionic conserva les pàgines anteriors al DOM: només compta la que es veu (la que hi ha a sobre).
      const box = content.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) continue;
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      if (!hit || !(hit === content || content.contains(hit))) continue;
      const scroller = content.shadowRoot?.querySelector<HTMLElement>('.inner-scroll');
      if (scroller && scroller.scrollWidth > scroller.clientWidth + 1) {
        const right = scroller.getBoundingClientRect().left + scroller.clientWidth;
        found.push(
          `${content.closest('.ion-page')?.tagName.toLowerCase()} (${scroller.scrollWidth}px: ${culprits(content, right)})`,
        );
      }
    }
    return found;
  });
  // Suau: es continua amb les altres pantalles i al final es veuen totes les que en tenen.
  expect.soft(overflow, `desplaçament horitzontal a ${context}`).toEqual([]);
}

/** Text al 200 % (WCAG 1.4.4): la mida de lletra de l'arrel es duplica. */
export async function doubleTextSize(page: Page): Promise<void> {
  await page.addStyleTag({ content: 'html { font-size: 200% !important; }' });
}
