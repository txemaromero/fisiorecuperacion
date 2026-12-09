import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  consentDecisions,
  createUser,
  type LegalDocs,
  login,
  mailbox,
  seedLegalDocuments,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

describe('Legal texts and consents (e2e)', () => {
  let t: TestApp;
  let docs: LegalDocs;
  const http = () => request(t.app.getHttpServer());

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    mailbox(t.app).clear();
    docs = await seedLegalDocuments(t.prisma);
  });

  describe('legal texts', () => {
    it('lists the current version of each text without the body', async () => {
      const res = await http().get('/legal?locale=ca').expect(200);
      expect(res.body).toHaveLength(4);
      expect(res.body[0]).toMatchObject({ version: '1.0', locale: 'ca' });
      expect(res.body[0].body).toBeUndefined();
    });

    it('serves the latest text with the controller placeholders replaced', async () => {
      const res = await http().get('/legal/privacy/latest').expect(200);
      expect(res.body).toMatchObject({ type: 'PRIVACY', version: '1.0' });
      expect(res.body.body).toContain('Responsable: [Entitat responsable] (dpd@example.test).');
      expect(res.body.body).not.toContain('{{');
    });

    it('falls back to Catalan and ignores texts scheduled for the future', async () => {
      await t.prisma.legalDocument.create({
        data: {
          type: 'TERMS',
          version: '2.0',
          locale: 'ca',
          title: 'Termes 2.0',
          body: 'futur',
          publishedAt: new Date(Date.now() + 86_400_000),
        },
      });
      const res = await http().get('/legal/TERMS/latest?locale=es').expect(200);
      expect(res.body).toMatchObject({ version: '1.0', locale: 'ca' });
      await http().get('/legal/unknown/latest').expect(404);
    });
  });

  describe('consents', () => {
    let accessToken: string;

    beforeEach(async () => {
      const user = await createUser(t.app, t.prisma, { email: 'pau@example.test' });
      await t.prisma.consent.createMany({
        data: consentDecisions(docs).map((c) => ({
          userId: user.id,
          grantedById: user.id,
          type: c.type,
          granted: c.granted,
          documentId: c.documentId ?? docs.PRIVACY.id,
        })),
      });
      ({ accessToken } = await login(t.app, 'pau@example.test'));
    });

    const auth = (req: request.Test) => req.set('Authorization', `Bearer ${accessToken}`);

    it('reports the current state with nothing pending', async () => {
      const res = await auth(http().get('/me/consents')).expect(200);
      expect(res.body.pending).toEqual([]);
      expect(res.body.consents).toHaveLength(6);
      expect(res.body.consents.find((c: { type: string }) => c.type === 'TERMS')).toMatchObject({
        required: true,
        granted: true,
        version: '1.0',
        outdated: false,
      });
    });

    it('asks to accept again when a new version of a text is published', async () => {
      const [v11] = await Promise.all([
        t.prisma.legalDocument.create({
          data: { type: 'TERMS', version: '1.1', locale: 'ca', title: 'Termes 1.1', body: 'nou' },
        }),
      ]);

      const me = await auth(http().get('/me')).expect(200);
      expect(me.body.pendingConsents).toEqual(['TERMS']);

      // No es pot acceptar la versió antiga…
      const outdated = await auth(http().post('/me/consents'))
        .send({ consents: [{ type: 'TERMS', granted: true, documentId: docs.TERMS.id }] })
        .expect(409);
      expect(outdated.body).toMatchObject({
        code: 'CONSENT_OUTDATED',
        details: { currentVersion: '1.1' },
      });

      // …sí la nova.
      const res = await auth(http().post('/me/consents'))
        .send({ consents: [{ type: 'TERMS', granted: true, documentId: v11!.id }] })
        .expect(201);
      expect(res.body.pending).toEqual([]);
      expect(res.body.consents.find((c: { type: string }) => c.type === 'TERMS').version).toBe(
        '1.1',
      );
    });

    it('lets the user revoke and grant optional consents, keeping the history', async () => {
      await auth(http().post('/me/consents'))
        .send({ consents: [{ type: 'MARKETING', granted: true }] })
        .expect(201);
      const res = await auth(http().post('/me/consents'))
        .send({ consents: [{ type: 'MARKETING', granted: false }] })
        .expect(201);
      expect(res.body.consents.find((c: { type: string }) => c.type === 'MARKETING').granted).toBe(
        false,
      );

      const history = await t.prisma.consent.findMany({
        where: { type: 'MARKETING' },
        orderBy: { createdAt: 'asc' },
      });
      expect(history.map((c) => c.granted)).toEqual([false, true, false]);
      expect(await t.prisma.auditLog.count({ where: { action: 'consent.update' } })).toBe(2);
    });

    it('marks a revoked required consent as pending', async () => {
      const res = await auth(http().post('/me/consents'))
        .send({ consents: [{ type: 'HEALTH_DATA', granted: false }] })
        .expect(201);
      expect(res.body.pending).toEqual(['HEALTH_DATA']);
    });

    it('keeps the consent records append-only at database level', async () => {
      await expect(t.prisma.consent.updateMany({ data: { granted: false } })).rejects.toThrow(
        /només inserció/,
      );
      await expect(t.prisma.consent.deleteMany({})).rejects.toThrow(/només inserció/);
      await expect(t.prisma.auditLog.deleteMany({})).rejects.toThrow(/només inserció/);
    });
  });
});
