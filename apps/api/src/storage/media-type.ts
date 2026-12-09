import { ALLOWED_MEDIA_TYPES, type MediaKind } from '@e-rehab/shared';

/** Bytes que cal llegir del començament del fitxer per reconèixer-ne el tipus. */
export const SNIFF_BYTES = 32;

const MP4_BRANDS = new Set([
  'isom',
  'iso2',
  'iso4',
  'iso5',
  'iso6',
  'mp41',
  'mp42',
  'avc1',
  'dash',
  'M4V ',
  'mmp4',
]);

const startsWith = (buf: Buffer, bytes: number[], offset = 0): boolean =>
  bytes.every((byte, i) => buf[offset + i] === byte);

const UTF8_BOM = [0xef, 0xbb, 0xbf];
const WEBVTT = Buffer.from('WEBVTT', 'latin1');

/**
 * Capçalera WebVTT: BOM opcional, «WEBVTT» i, després, un espai, un tabulador, un salt de línia o el
 * final del fitxer (així «WEBVTTX» no hi compta).
 */
function isWebVttHeader(buf: Buffer): boolean {
  const start = startsWith(buf, UTF8_BOM) ? UTF8_BOM.length : 0;
  if (!buf.subarray(start, start + WEBVTT.length).equals(WEBVTT)) return false;
  const next = buf[start + WEBVTT.length];
  return next === undefined || next === 0x20 || next === 0x09 || next === 0x0a || next === 0x0d;
}

/**
 * Tipus real d'un fitxer a partir dels primers bytes ("magic numbers"), sense fiar-se de l'extensió
 * ni del Content-Type que declara el client. Només reconeix els tipus admesos.
 */
export function detectMediaType(buf: Buffer): string | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  if (startsWith(buf, [0x1a, 0x45, 0xdf, 0xa3])) return 'video/webm';
  if (buf.toString('latin1', 4, 8) === 'ftyp' && MP4_BRANDS.has(buf.toString('latin1', 8, 12))) {
    return 'video/mp4';
  }
  if (isWebVttHeader(buf)) return 'text/vtt';
  return null;
}

/**
 * Un fitxer de subtítols sencer (ADR-083): la capçalera WebVTT, UTF-8 vàlid i cap byte nul. Els
 * primers bytes no basten per a un fitxer de text.
 */
export function isValidWebVtt(buf: Buffer): boolean {
  if (!isWebVttHeader(buf) || buf.includes(0)) return false;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return true;
  } catch {
    return false;
  }
}

export function isAllowedMediaType(kind: MediaKind, mimeType: string): boolean {
  return ALLOWED_MEDIA_TYPES[kind].includes(mimeType);
}

export const EXTENSIONS: Readonly<Record<string, string>> = {
  'video/mp4': 'mp4',
  'video/webm': 'webm',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'text/vtt': 'vtt',
};
