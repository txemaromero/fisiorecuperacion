import {
  type AssessmentKind,
  type BodySide,
  type ComparisonRow,
  INTL_LOCALE,
  type Locale,
} from '@e-rehab/shared';
import { activeLocale, tr } from '../i18n/i18n.service';

/*
 * Etiquetes de les valoracions clíniques en l'idioma actiu (ADR-059). Són funcions: dins d'un
 * `computed` o d'una plantilla es tornen a calcular en canviar d'idioma.
 */

/** «Inicial», «Seguiment», «Final». */
export function assessmentKindLabel(kind: AssessmentKind): string {
  return tr(`assessments.kind.${kind}`);
}

/** «Valoració inicial», «Valoració de seguiment», «Valoració final». */
export function assessmentKindLongLabel(kind: AssessmentKind): string {
  return tr(`assessments.kindLong.${kind}`);
}

export function bodySideLabel(side: BodySide): string {
  return tr(`assessments.side.${side}`);
}

/** «3 · Moviment contra la gravetat». */
export function danielsLabel(grade: number): string {
  return tr(`assessments.daniels.g${grade}`);
}

/** Sentit del canvi d'una fila de la comparativa. */
export type ComparisonChange = 'better' | 'worse' | 'same' | 'none';

export function comparisonChange(row: Pick<ComparisonRow, 'delta' | 'improved'>): ComparisonChange {
  if (row.delta === null) return 'none';
  if (row.delta === 0 || row.improved === null) return 'same';
  return row.improved ? 'better' : 'worse';
}

/** «Millora», «Empitjora», «Sense canvis» o «Sense dades»: el color no és l'única senyal. */
export function comparisonChangeLabel(row: Pick<ComparisonRow, 'delta' | 'improved'>): string {
  return tr(`assessments.comparison.change.${comparisonChange(row)}`);
}

/** «Balanç articular: Genoll · Flexió (Dret)», «Escala específica: KOOS», «Dolor». */
export function comparisonRowLabel(row: Pick<ComparisonRow, 'metric' | 'label' | 'side'>): string {
  const metric = tr(`assessments.comparison.metric.${row.metric}`);
  if (!row.label) return metric;
  return row.side
    ? tr('assessments.comparison.withSide', {
        metric,
        label: row.label,
        side: bodySideLabel(row.side).toLowerCase(),
      })
    : tr('assessments.comparison.withLabel', { metric, label: row.label });
}

/** Valor amb la unitat de la mètrica: «95°», «4/5», «7/10», «62/100». */
export function comparisonValue(
  row: Pick<ComparisonRow, 'metric'>,
  value: number | null,
  scaleMax: number | null = null,
  locale: Locale = activeLocale(),
): string {
  if (value === null) return '—';
  const number = new Intl.NumberFormat(INTL_LOCALE[locale]).format(value);
  switch (row.metric) {
    case 'rangeOfMotion':
      return `${number}°`;
    case 'muscleStrength':
      return `${number}/5`;
    case 'exercisesPerWeek':
      return number;
    case 'specificScale':
      return scaleMax === null ? number : `${number}/${scaleMax}`;
    default:
      return `${number}/10`;
  }
}

/** Diferència amb signe: «+15°», «−2», «0». */
export function comparisonDelta(
  row: Pick<ComparisonRow, 'metric' | 'delta'>,
  locale: Locale = activeLocale(),
): string {
  if (row.delta === null) return '—';
  const number = new Intl.NumberFormat(INTL_LOCALE[locale], { signDisplay: 'exceptZero' })
    .format(row.delta)
    .replace('-', '−');
  return row.metric === 'rangeOfMotion' ? `${number}°` : number;
}
