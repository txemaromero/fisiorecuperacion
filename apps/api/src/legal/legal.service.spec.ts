import type { ConfigService } from '@nestjs/config';
import type { Locale } from '@e-rehab/shared';
import { describe, expect, it, vi } from 'vitest';
import type { Env } from '../config/env';
import type { PrismaService } from '../prisma/prisma.service';
import { LegalService, renderLegalBody } from './legal.service';

const BODY = 'Responsable: {{ENTITAT}}, {{ADREÇA}} ({{EMAIL_DPD}}). {{ALTRE}}';

/** Servei amb els textos publicats en aquests idiomes i aquesta configuració del responsable. */
function service(locales: Locale[], env: Partial<Env> = {}): LegalService {
  const findFirst = vi.fn(({ where }: { where: { locale: Locale } }) =>
    Promise.resolve(
      locales.includes(where.locale)
        ? {
            id: `terms-${where.locale}`,
            type: 'TERMS',
            version: '1.1',
            locale: where.locale,
            title: 'Termes',
            body: BODY,
            publishedAt: new Date('2026-12-08T00:00:00Z'),
          }
        : null,
    ),
  );
  const prisma = { legalDocument: { findFirst } } as unknown as PrismaService;
  const values: Partial<Env> = { LEGAL_DPO_EMAIL: 'dpd@example.test', ...env };
  const config = {
    get: (key: keyof Env) => values[key],
  } as unknown as ConfigService<Env, true>;
  return new LegalService(prisma, config);
}

describe('LegalService', () => {
  it('shows the unset fields in the language of the text', async () => {
    const legal = service(['ca', 'es', 'en']);
    expect((await legal.getCurrent('TERMS', 'ca'))?.body).toBe(
      "Responsable: [Entitat responsable], [Adreça de l'entitat] (dpd@example.test). {{ALTRE}}",
    );
    expect((await legal.getCurrent('TERMS', 'es'))?.body).toBe(
      'Responsable: [Entidad responsable], [Dirección de la entidad] (dpd@example.test). {{ALTRE}}',
    );
    expect((await legal.getCurrent('TERMS', 'en'))?.body).toBe(
      'Responsable: [Responsible entity], [Address of the entity] (dpd@example.test). {{ALTRE}}',
    );
  });

  it('uses the Catalan markers when the text falls back to Catalan', async () => {
    const doc = await service(['ca']).getCurrent('TERMS', 'en');
    expect(doc).toMatchObject({ locale: 'ca' });
    expect(doc?.body).toContain('[Entitat responsable]');
  });

  it('uses the configured details in every language', async () => {
    const legal = service(['ca', 'es'], {
      LEGAL_ENTITY: 'Fundació Exemple',
      LEGAL_ADDRESS: 'Carrer Major 1, Barcelona',
    });
    for (const locale of ['ca', 'es'] as const) {
      expect((await legal.getCurrent('TERMS', locale))?.body).toBe(
        'Responsable: Fundació Exemple, Carrer Major 1, Barcelona (dpd@example.test). {{ALTRE}}',
      );
    }
    expect(await service([]).getCurrent('TERMS', 'ca')).toBeNull();
  });

  it('leaves unknown placeholders as they are', () => {
    expect(renderLegalBody('{{ ENTITAT }} {{X}}', { ENTITAT: 'E' })).toBe('E {{X}}');
  });
});
