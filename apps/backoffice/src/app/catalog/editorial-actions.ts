import { type ContentStatus, EDITORIAL_TRANSITIONS, type Role } from '@e-rehab/shared';

/*
 * Què pot fer cada rol en cada estat del flux editorial (ADR-026). És el mirall de `assertTransition`
 * (apps/api/src/catalog/editorial-policy.ts): la interfície només ensenya les accions permeses, però
 * l'API ho torna a comprovar sempre.
 */

/** Creen, editen i publiquen contingut. */
export const EDITOR_ROLES: readonly Role[] = ['CONTENT_EDITOR', 'ADMIN'];
/** Revisen el contingut (validar o demanar canvis): els professionals sanitaris de l'equip. */
export const REVIEWER_ROLES: readonly Role[] = ['PHYSIO', 'CONTENT_EDITOR', 'ADMIN'];

export type EditorialActionKind =
  /** Esborrany → en revisió. */
  | 'submit'
  /** En revisió → validat (mai l'autor). */
  | 'validate'
  /** En revisió → esborrany, per part d'un revisor. */
  | 'requestChanges'
  /** En revisió → esborrany, per part de l'autor. */
  | 'withdrawReview'
  /** Validat → publicat. */
  | 'publish'
  /** Validat → esborrany. */
  | 'backToDraft'
  /** Publicat → esborrany (deixa de veure's i perd la validació). */
  | 'unpublish'
  /** Publicat → arxivat. */
  | 'archive'
  /** Arxivat → esborrany. */
  | 'restore'
  /** Qualsevol altra transició que s'afegeixi a `EDITORIAL_TRANSITIONS`. */
  | 'move';

export interface EditorialAction {
  kind: EditorialActionKind;
  to: ContentStatus;
  /** Acció principal de l'estat (botó destacat). */
  primary: boolean;
}

export interface EditorialSubject {
  status: ContentStatus;
  authorId: string;
  validatedById: string | null;
}

export interface EditorialViewer {
  id: string;
  role: Role;
}

/** Avisos per a qui no pot fer res en aquest estat (o n'espera un altre). */
export type EditorialHint = 'awaitingReviewer' | 'awaitingPublication' | 'editorsOnly';

export function canEditCatalog(role: Role | null | undefined): boolean {
  return !!role && EDITOR_ROLES.includes(role);
}

/** Només s'edita l'esborrany, i només l'equip editorial. */
export function isEditable(status: ContentStatus, viewer: EditorialViewer | null): boolean {
  return status === 'DRAFT' && canEditCatalog(viewer?.role);
}

function kindOf(from: ContentStatus, to: ContentStatus, isAuthor: boolean): EditorialActionKind {
  switch (`${from}>${to}`) {
    case 'DRAFT>IN_REVIEW':
      return 'submit';
    case 'IN_REVIEW>VALIDATED':
      return 'validate';
    case 'IN_REVIEW>DRAFT':
      return isAuthor ? 'withdrawReview' : 'requestChanges';
    case 'VALIDATED>PUBLISHED':
      return 'publish';
    case 'VALIDATED>DRAFT':
      return 'backToDraft';
    case 'PUBLISHED>DRAFT':
      return 'unpublish';
    case 'PUBLISHED>ARCHIVED':
      return 'archive';
    case 'ARCHIVED>DRAFT':
      return 'restore';
    default:
      return 'move';
  }
}

const PRIMARY: readonly EditorialActionKind[] = ['submit', 'validate', 'publish'];

/** Si aquest professional pot fer la transició (les mateixes regles que l'API). */
function allowed(
  subject: EditorialSubject,
  to: ContentStatus,
  viewer: EditorialViewer,
  isAuthor: boolean,
): boolean {
  if (subject.status === 'IN_REVIEW') {
    if (!REVIEWER_ROLES.includes(viewer.role)) return false;
    return !(to === 'VALIDATED' && isAuthor);
  }
  if (!EDITOR_ROLES.includes(viewer.role)) return false;
  if (to === 'PUBLISHED') {
    return !!subject.validatedById && subject.validatedById !== subject.authorId;
  }
  return true;
}

/** Accions del flux que veu aquest professional, en l'ordre de `EDITORIAL_TRANSITIONS`. */
export function editorialActions(
  subject: EditorialSubject,
  viewer: EditorialViewer | null,
): EditorialAction[] {
  if (!viewer) return [];
  const isAuthor = viewer.id === subject.authorId;
  return EDITORIAL_TRANSITIONS[subject.status]
    .filter((to) => allowed(subject, to, viewer, isAuthor))
    .map((to) => {
      const kind = kindOf(subject.status, to, isAuthor);
      return { kind, to, primary: PRIMARY.includes(kind) };
    });
}

/** Explicació per a qui espera un altre professional (o no pot intervenir en aquest estat). */
export function editorialHint(
  subject: EditorialSubject,
  viewer: EditorialViewer | null,
): EditorialHint | null {
  if (!viewer) return null;
  const isEditor = EDITOR_ROLES.includes(viewer.role);
  if (subject.status === 'IN_REVIEW' && viewer.id === subject.authorId) return 'awaitingReviewer';
  if (subject.status === 'VALIDATED' && !isEditor) return 'awaitingPublication';
  if (!isEditor && subject.status !== 'IN_REVIEW') return 'editorsOnly';
  return null;
}
