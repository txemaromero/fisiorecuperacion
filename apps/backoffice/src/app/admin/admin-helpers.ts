import {
  type AppLinks,
  type BoAppSettingsInput,
  type BoRightsRequestView,
  type CreateProfessionalInput,
  INTL_LOCALE,
  type LegalDocumentSummary,
  type LegalDocumentType,
  type Locale,
  PROFESSIONAL_ROLE_OPTIONS,
  type ProfessionalRole,
  type Role,
  type Sponsor,
  type UploadLimits,
  type UserStatus,
} from '@e-rehab/shared';
import { type DateValue, isoDate } from '../core/date-fields';
import { activeLocale, tr } from '../i18n/i18n.service';
import { todayLocal } from '../plans/plan-labels';

/*
 * Ajudants de l'administració (RF-BO-7, ADR-062): etiquetes en l'idioma actiu i càlculs purs que es
 * proven a `admin.spec.ts`.
 */

const TIME_ZONE = 'Europe/Madrid';

export function roleLabel(role: Role | null): string {
  return role ? tr(`admin.roles.${role}`) : tr('common.none');
}

export function userStatusLabel(status: UserStatus): string {
  return tr(`admin.statuses.${status}`);
}

export function legalTypeLabel(type: LegalDocumentType): string {
  return tr(`admin.legalTypes.${type}`);
}

export function isProfessional(role: Role): role is ProfessionalRole {
  return (PROFESSIONAL_ROLE_OPTIONS as readonly Role[]).includes(role);
}

/** «28/11/2026, 10:05» a l'hora de Madrid, amb el format de l'idioma. */
export function dateTimeLabel(iso: string, locale: Locale = activeLocale()): string {
  return new Date(iso).toLocaleString(INTL_LOCALE[locale], {
    timeZone: TIME_ZONE,
    dateStyle: 'short',
    timeStyle: 'short',
  });
}

/** Còpia de la llista amb l'element `index` mogut una posició amunt (-1) o avall (+1). */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  const copy = [...list];
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return copy;
  [copy[index], copy[target]] = [copy[target]!, copy[index]!];
  return copy;
}

// ---------------------------------------------------------------------------
// Alta d'un professional
// ---------------------------------------------------------------------------

export interface ProfessionalFormValue {
  fullName: string;
  email: string;
  role: ProfessionalRole;
  locale: Locale;
  collegiateNumber: string;
  specialty: string;
}

/** Cos de `POST /bo/users`: sense espais sobrers i sense els camps opcionals buits. */
export function professionalInput(value: ProfessionalFormValue): CreateProfessionalInput {
  const collegiateNumber = value.collegiateNumber.trim();
  const specialty = value.specialty.trim();
  return {
    fullName: value.fullName.trim(),
    email: value.email.trim().toLowerCase(),
    role: value.role,
    locale: value.locale,
    ...(collegiateNumber && { collegiateNumber }),
    ...(specialty && { specialty }),
  };
}

// ---------------------------------------------------------------------------
// Ajustos de la app (un bloc per petició: només s'envia el que es desa)
// ---------------------------------------------------------------------------

export interface LinksFormValue {
  social: { network: string; url: string }[];
  appStore: string;
  googlePlay: string;
  supportEmail: string;
  website: string;
}

const optional = (value: string | null | undefined): string | null => value?.trim() || null;

/** Enllaços: textos nets, camps buits a null i sense les files de xarxes buides. */
export function linksInput(value: LinksFormValue): BoAppSettingsInput {
  const links: AppLinks = {
    social: value.social
      .map((s) => ({ network: s.network.trim(), url: s.url.trim() }))
      .filter((s) => s.network || s.url),
    appStore: optional(value.appStore),
    googlePlay: optional(value.googlePlay),
    supportEmail: optional(value.supportEmail),
    website: optional(value.website),
  };
  return { links };
}

/** Formulari d'enllaços a partir dels desats (null → camp buit). */
export function linksFormValue(links: AppLinks): LinksFormValue {
  return {
    social: links.social.map((s) => ({ ...s })),
    appStore: links.appStore ?? '',
    googlePlay: links.googlePlay ?? '',
    supportEmail: links.supportEmail ?? '',
    website: links.website ?? '',
  };
}

export interface SponsorValue {
  id: string;
  name: string;
  url: string;
  logoAssetId: string;
  visible: boolean;
}

/** Patrocinadors en l'ordre de la pantalla (l'ordre és el de la llista). */
export function sponsorsInput(sponsors: readonly SponsorValue[]): BoAppSettingsInput {
  return {
    sponsors: sponsors.map((s): Sponsor => ({
      id: s.id,
      name: s.name.trim(),
      url: optional(s.url),
      logoAssetId: s.logoAssetId,
      visible: s.visible,
    })),
  };
}

/** Límits en MB (els camps numèrics poden arribar com a text); null torna als de l'entorn. */
export function limitsInput(
  limits: Record<keyof UploadLimits, unknown> | null,
): BoAppSettingsInput {
  if (limits === null) return { limits: null };
  return {
    limits: {
      catalogVideoMb: Number(limits.catalogVideoMb),
      catalogImageMb: Number(limits.catalogImageMb),
      chatVideoMb: Number(limits.chatVideoMb),
      chatImageMb: Number(limits.chatImageMb),
    },
  };
}

// ---------------------------------------------------------------------------
// Textos legals
// ---------------------------------------------------------------------------

export type LegalState = 'CURRENT' | 'SCHEDULED' | 'PREVIOUS';

/**
 * Estat de cada versió per tipus i idioma: la vigent és la més recent que ja ha entrat en vigor; les
 * de data futura són programades, i la resta, anteriors.
 */
export function legalStates(
  docs: readonly LegalDocumentSummary[],
  now = new Date(),
): Map<string, LegalState> {
  const states = new Map<string, LegalState>();
  const current = new Map<string, LegalDocumentSummary>();
  for (const doc of docs) {
    if (Date.parse(doc.publishedAt) > now.getTime()) {
      states.set(doc.id, 'SCHEDULED');
      continue;
    }
    const key = `${doc.type}|${doc.locale}`;
    const best = current.get(key);
    if (!best || Date.parse(doc.publishedAt) > Date.parse(best.publishedAt)) current.set(key, doc);
  }
  for (const doc of docs) if (!states.has(doc.id)) states.set(doc.id, 'PREVIOUS');
  for (const doc of current.values()) states.set(doc.id, 'CURRENT');
  return states;
}

/** Versió vigent d'un tipus en un idioma o, si no n'hi ha, en català (com fa l'API). */
export function currentLegal(
  docs: readonly LegalDocumentSummary[],
  type: LegalDocumentType,
  locale: Locale,
  now = new Date(),
): LegalDocumentSummary | null {
  const states = legalStates(docs, now);
  const find = (l: Locale) =>
    docs.find((d) => d.type === type && d.locale === l && states.get(d.id) === 'CURRENT') ?? null;
  return find(locale) ?? (locale === 'ca' ? null : find('ca'));
}

/** Versió següent: «1.0» → «1.1», «1.0.1» → «1.0.2». */
export function nextVersion(version: string): string {
  const parts = version.split('.');
  const last = Number(parts.at(-1));
  if (parts.length < 2 || !Number.isInteger(last)) return version;
  return [...parts.slice(0, -1), String(last + 1)].join('.');
}

// ---------------------------------------------------------------------------
// Sol·licituds de drets (art. 12.3 RGPD: resposta en el termini d'un mes)
// ---------------------------------------------------------------------------

/** Data límit (AAAA-MM-DD, Madrid): el mateix dia del mes següent o l'últim d'aquell mes. */
export function rightsDeadline(createdAt: string): string {
  const [y, m, d] = todayLocal(new Date(createdAt)).split('-').map(Number) as [
    number,
    number,
    number,
  ];
  const year = m === 12 ? y + 1 : y;
  const month = m === 12 ? 1 : m + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** Dies (naturals) de `from` a `to`, totes dues AAAA-MM-DD. */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Pendents primer (la més antiga, que venç abans, al davant); després les resoltes, la més nova primer. */
export function rightsOrder(requests: readonly BoRightsRequestView[]): BoRightsRequestView[] {
  return [...requests].sort((a, b) => {
    if (a.status !== b.status) return a.status === 'OPEN' ? -1 : 1;
    if (a.status === 'OPEN') return a.createdAt.localeCompare(b.createdAt);
    return (b.resolvedAt ?? b.createdAt).localeCompare(a.resolvedAt ?? a.createdAt);
  });
}

// ---------------------------------------------------------------------------
// Auditoria
// ---------------------------------------------------------------------------

/** Minuts que Madrid va per davant de l'UTC en un instant (60 a l'hivern, 120 a l'estiu). */
function madridOffsetMinutes(at: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(at);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((p) => p.type === type)?.value);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'));
  return Math.round((asUtc - at.getTime()) / 60_000);
}

/** Les 00:00 d'un dia (AAAA-MM-DD) a Madrid, com a instant. */
export function madridStartOfDay(date: string): Date {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const utc = Date.UTC(y, m - 1, d);
  let offset = madridOffsetMinutes(new Date(utc));
  const guess = utc - offset * 60_000;
  offset = madridOffsetMinutes(new Date(guess));
  return new Date(utc - offset * 60_000);
}

/** Dia següent (AAAA-MM-DD). */
export function nextDay(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

export interface AuditFilterValue {
  actorId: string;
  subjectUserId: string;
  action: string;
  from: DateValue | null;
  to: DateValue | null;
}

/**
 * Consulta de l'auditoria: «des de» comença a les 00:00 del dia i «fins a» inclou tot el dia. Per
 * carregar-ne més, `before` és la data de l'última entrada rebuda.
 */
export function auditQueryOf(
  filter: AuditFilterValue,
  before?: string,
): {
  actorId?: string;
  subjectUserId?: string;
  action?: string;
  after?: string;
  before?: string;
} {
  const action = filter.action.trim();
  const from = isoDate(filter.from);
  const to = isoDate(filter.to);
  return {
    ...(filter.actorId && { actorId: filter.actorId }),
    ...(filter.subjectUserId && { subjectUserId: filter.subjectUserId }),
    ...(action && { action }),
    ...(from && { after: madridStartOfDay(from).toISOString() }),
    ...(before ? { before } : to && { before: madridStartOfDay(nextDay(to)).toISOString() }),
  };
}
