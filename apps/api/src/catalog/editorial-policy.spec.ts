import type { ContentStatus, Role } from '@e-rehab/shared';
import { describe, expect, it } from 'vitest';
import { assertTransition } from './editorial-policy';

const author = { id: 'author', role: 'CONTENT_EDITOR' as Role };
const editor = { id: 'editor', role: 'CONTENT_EDITOR' as Role };
const physio = { id: 'physio', role: 'PHYSIO' as Role };
const admin = { id: 'admin', role: 'ADMIN' as Role };
const patient = { id: 'patient', role: 'PATIENT' as Role };

const attempt =
  (
    from: ContentStatus,
    to: ContentStatus,
    actor: { id: string; role: Role },
    validatedById: string | null = null,
  ) =>
  () =>
    assertTransition({ from, to, actor, authorId: author.id, validatedById });

describe('assertTransition', () => {
  it('follows DRAFT → IN_REVIEW → VALIDATED → PUBLISHED → ARCHIVED', () => {
    expect(attempt('DRAFT', 'IN_REVIEW', author)).not.toThrow();
    expect(attempt('IN_REVIEW', 'VALIDATED', physio)).not.toThrow();
    expect(attempt('VALIDATED', 'PUBLISHED', editor, physio.id)).not.toThrow();
    expect(attempt('PUBLISHED', 'ARCHIVED', admin)).not.toThrow();
    expect(attempt('ARCHIVED', 'DRAFT', editor)).not.toThrow();
  });

  it('rejects transitions outside the workflow', () => {
    expect(attempt('DRAFT', 'PUBLISHED', admin)).toThrow(/No es pot passar/);
    expect(attempt('DRAFT', 'VALIDATED', physio)).toThrow(/No es pot passar/);
    expect(attempt('ARCHIVED', 'PUBLISHED', admin)).toThrow(/No es pot passar/);
  });

  it('does not let the author validate their own content', () => {
    expect(attempt('IN_REVIEW', 'VALIDATED', author)).toThrow(/propi contingut/);
    // L'autor sí que pot retornar-lo a esborrany.
    expect(attempt('IN_REVIEW', 'DRAFT', author)).not.toThrow();
  });

  it('publishes only what someone other than the author validated', () => {
    expect(attempt('VALIDATED', 'PUBLISHED', editor, null)).toThrow(/validació/);
    expect(attempt('VALIDATED', 'PUBLISHED', editor, author.id)).toThrow(/validació/);
  });

  it('lets physios review but not create, publish or archive', () => {
    expect(attempt('IN_REVIEW', 'DRAFT', physio)).not.toThrow();
    expect(attempt('DRAFT', 'IN_REVIEW', physio)).toThrow(/editors/);
    expect(attempt('VALIDATED', 'PUBLISHED', physio, editor.id)).toThrow(/editors/);
    expect(attempt('PUBLISHED', 'ARCHIVED', physio)).toThrow(/editors/);
  });

  it('denies patients', () => {
    expect(attempt('IN_REVIEW', 'VALIDATED', patient)).toThrow(/professional/);
  });
});
