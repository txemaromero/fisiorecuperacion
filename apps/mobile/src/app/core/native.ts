import { Capacitor } from '@capacitor/core';

/**
 * Diferències entre l'app nativa (Capacitor, ADR-070) i la web. Els plugins nadius es carreguen amb
 * `import()` només quan calen: el bundle inicial de la web no creix.
 */

/** L'app s'executa dins dels projectes nadius (Android o iOS), no en un navegador. */
export function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

/** Adreça absoluta `http(s)`: les úniques que s'obren fora de l'app. */
export function isExternalUrl(url: string | null | undefined): url is string {
  return typeof url === 'string' && /^https?:\/\//i.test(url);
}

/**
 * Obre una adreça externa: a l'app nativa, al navegador del sistema dins de l'app (`@capacitor/browser`,
 * SFSafariViewController / Custom Tabs); a la web, en una pestanya nova. Mai no falla.
 */
export async function openExternal(url: string): Promise<void> {
  if (isNative()) {
    try {
      const { Browser } = await import('@capacitor/browser');
      await Browser.open({ url });
      return;
    } catch {
      // Sense el plugin: com a la web (el WebView l'envia al navegador del sistema).
    }
  }
  window.open(url, '_blank', 'noopener');
}

/**
 * El plugin `Filesystem`, carregat només quan cal (també per a l'autodiagnòstic, ADR-080: un `import()`
 * des d'un fragment mandrós el portaria al paquet inicial).
 */
export const filesystem = () => import('@capacitor/filesystem');

/** Carpeta de la memòria cau nativa on es deixen els fitxers que es comparteixen (ADR-076). */
export const SAVED_FILES_DIR = 'exports';

/**
 * Desa un fitxer generat per l'app (dades exportades, calendari .ics). A la web es descarrega; a l'app
 * nativa, es desa a la memòria cau i s'obre el full de compartir del sistema perquè la persona triï on
 * el desa o amb quina app l'obre. Si tanca el full sense triar res, no és cap error. La còpia de la
 * memòria cau s'esborra en el proper arrencament o en tancar la sessió (`purgeSavedFiles`).
 */
export async function saveFile(blob: Blob, filename: string, title = filename): Promise<void> {
  if (!isNative()) {
    download(blob, filename);
    return;
  }
  const [{ Directory, Filesystem }, { Share }] = await Promise.all([
    filesystem(),
    import('@capacitor/share'),
  ]);
  const { uri } = await Filesystem.writeFile({
    path: `${SAVED_FILES_DIR}/${filename}`,
    data: await toBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
  try {
    await Share.share({ title, files: [uri] });
  } catch (error) {
    if (!shareCancelled(error)) throw error;
  }
}

/**
 * Esborra els fitxers que `saveFile` ha deixat a la memòria cau: l'exportació té totes les dades de la
 * persona. No es fa just després de compartir-los perquè l'app que els rep (Android) els pot llegir
 * més tard. A la web no fa res i mai no falla.
 */
export async function purgeSavedFiles(): Promise<void> {
  if (!isNative()) return;
  try {
    const { Directory, Filesystem } = await filesystem();
    await Filesystem.rmdir({ path: SAVED_FILES_DIR, directory: Directory.Cache, recursive: true });
  } catch {
    // No hi ha cap fitxer desat.
  }
}

/** Android i iOS rebutgen amb «Share canceled» quan es tanca el full de compartir. */
function shareCancelled(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /cancel/i.test(message);
}

function download(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Contingut del fitxer en base64 (sense el prefix `data:…;base64,`), com el vol `Filesystem`. */
function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result);
      resolve(result.slice(result.indexOf(',') + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error('No s’ha pogut llegir el fitxer'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Aparença nativa en arrencar (ADR-070): s'amaga la pantalla de càrrega nativa quan Angular ja ha
 * pintat la primera vista (`launchAutoHide: false`) i la barra d'estat passa a text clar, sobre el blau
 * de l'app. També s'esborren els fitxers compartits l'última vegada (ADR-076). A la web no fa res; si un
 * plugin falla, l'app continua.
 */
export async function prepareNativeChrome(): Promise<void> {
  if (!isNative()) return;
  const [splash, statusBar] = await Promise.allSettled([
    import('@capacitor/splash-screen'),
    import('@capacitor/status-bar'),
  ]);
  if (statusBar.status === 'fulfilled') {
    const { StatusBar, Style } = statusBar.value;
    await StatusBar.setStyle({ style: Style.Dark }).catch(() => undefined);
  }
  if (splash.status === 'fulfilled') {
    await splash.value.SplashScreen.hide().catch(() => undefined);
  }
  await purgeSavedFiles();
}
