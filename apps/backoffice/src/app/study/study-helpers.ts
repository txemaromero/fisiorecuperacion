import type { StudyGroup } from '@e-rehab/shared';

/*
 * Ajudants del mode estudi i de l'exportació (RF-BO-8, ADR-065), provats a `study.spec.ts`.
 */

/** Sense camins ni caràcters de control: només el nom del fitxer. */
function safeName(name: string): string {
  const printable = [...name].filter((char) => char.charCodeAt(0) >= 0x20).join('');
  return (printable.split(/[\\/]/).at(-1) ?? '').trim();
}

/**
 * Nom del fitxer de la capçalera `Content-Disposition` (`filename*=UTF-8''…` té preferència sobre
 * `filename="…"`); si no n'hi ha cap de vàlid, el de reserva.
 */
export function filenameFromDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const extended = /filename\*\s*=\s*(?:UTF-8|ISO-8859-1)?'[^']*'([^;]+)/i.exec(header);
  if (extended?.[1]) {
    try {
      const name = safeName(decodeURIComponent(extended[1].trim().replace(/^"|"$/g, '')));
      if (name) return name;
    } catch {
      // Codificació incorrecta: provem amb `filename=`.
    }
  }
  const plain = /filename\s*=\s*(?:"([^"]*)"|([^;]+))/i.exec(header);
  const name = safeName(plain?.[1] ?? plain?.[2] ?? '');
  return name || fallback;
}

/** Desa un fitxer al dispositiu amb un enllaç `<a download>` temporal. */
export function saveBlob(blob: Blob, filename: string, doc: Document = document): void {
  const url = URL.createObjectURL(blob);
  const link = doc.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  doc.body.append(link);
  link.click();
  link.remove();
  // Deixem temps perquè el navegador comenci la descàrrega abans d'alliberar l'URL.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Recompte de la resposta d'una inscripció. */
export function enrollmentCounts(groups: Record<string, StudyGroup>): Record<StudyGroup, number> {
  const values = Object.values(groups);
  return {
    INTERVENTION: values.filter((g) => g === 'INTERVENTION').length,
    CONTROL: values.filter((g) => g === 'CONTROL').length,
  };
}
