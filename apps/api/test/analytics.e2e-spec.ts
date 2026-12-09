import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { AnalyticsService } from '../src/analytics/analytics.module';
import type { User } from '../src/generated/prisma/client';
import { Clock } from '../src/jobs/clock';
import { addLocalDays, localDateOf, toDateColumn } from '../src/plans/local-time';
import {
  consentDecisions,
  createUser,
  PASSWORD,
  seedLegalDocuments,
  tokenFor,
} from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

/** Analítica pròpia i mínima, només amb el consentiment ANALYTICS (ADR-073). */
describe('Analytics (e2e)', () => {
  let t: TestApp;
  let patient: User;
  let physio: User;
  let admin: User;
  let today: string;

  const as = (user: User) => {
    const token = tokenFor(t.app, user);
    const http = request(t.app.getHttpServer());
    return {
      get: (url: string) => http.get(url).set('Authorization', `Bearer ${token}`),
      post: (url: string) => http.post(url).set('Authorization', `Bearer ${token}`),
      delete: (url: string) => http.delete(url).set('Authorization', `Bearer ${token}`),
    };
  };
  const consent = (granted: boolean) =>
    t.prisma.consent.create({ data: { userId: patient.id, type: 'ANALYTICS', granted } });

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    today = localDateOf(t.app.get(Clock).now());
    patient = await createUser(t.app, t.prisma, { email: 'anna@example.test' });
    physio = await createUser(t.app, t.prisma, { email: 'fisio@example.test', role: 'PHYSIO' });
    admin = await createUser(t.app, t.prisma, { email: 'admin@example.test', role: 'ADMIN' });
    await t.prisma.physioAssignment.create({
      data: { patientId: patient.id, physioId: physio.id, assignedById: admin.id },
    });
  });

  it('stores nothing without the ANALYTICS consent', async () => {
    const visits = [{ screen: '/tabs/exercicis', day: today, count: 3 }];
    const res = await as(patient).post('/me/analytics').send({ visits }).expect(202);
    expect(res.body).toEqual({ accepted: 0 });
    await consent(true);
    await consent(false);
    expect((await as(patient).post('/me/analytics').send({ visits }).expect(202)).body).toEqual({
      accepted: 0,
    });
    expect(await t.prisma.screenVisit.count()).toBe(0);
  });

  it('adds up anonymous screen visits and drops identifiers and old days', async () => {
    await consent(true);
    const res = await as(patient)
      .post('/me/analytics')
      .send({
        visits: [
          { screen: '/tabs/exercicis', day: today, count: 2 },
          { screen: '/tabs/exercicis', day: today, count: 1 },
          { screen: '/sessio/:id', day: addLocalDays(today, -1), count: 1 },
          { screen: `/sessio/${patient.id}`, day: today, count: 1 },
          { screen: '/tabs/xat', day: addLocalDays(today, -30), count: 1 },
          { screen: '/tabs/xat', day: addLocalDays(today, 2), count: 1 },
        ],
      })
      .expect(202);
    expect(res.body).toEqual({ accepted: 2 });
    await as(patient)
      .post('/me/analytics')
      .send({ visits: [{ screen: '/tabs/exercicis', day: today, count: 4 }] })
      .expect(202);
    const rows = await t.prisma.screenVisit.findMany({ orderBy: { screen: 'asc' } });
    expect(rows.map((r) => [r.screen, r.count])).toEqual([
      ['/sessio/:id', 1],
      ['/tabs/exercicis', 7],
    ]);
  });

  it('validates the batch and is only for app users', async () => {
    await consent(true);
    const many = Array.from({ length: 101 }, () => ({ screen: '/', day: today, count: 1 }));
    await as(patient).post('/me/analytics').send({ visits: many }).expect(400);
    await as(patient)
      .post('/me/analytics')
      .send({ visits: [{ screen: '/', day: today, count: 0 }] })
      .expect(400);
    await as(physio)
      .post('/me/analytics')
      .send({ visits: [{ screen: '/', day: today, count: 1 }] })
      .expect(403);
  });

  it('forgets the visits when the consent is revoked or the account is deleted', async () => {
    const docs = await seedLegalDocuments(t.prisma);
    await as(patient)
      .post('/me/consents')
      .send({ consents: consentDecisions(docs, { ANALYTICS: true }) })
      .expect(201);
    const visits = [{ screen: '/tabs/calendari', day: today, count: 1 }];
    await as(patient).post('/me/analytics').send({ visits }).expect(202);
    await as(patient)
      .post('/me/consents')
      .send({ consents: [{ type: 'ANALYTICS', granted: false }] })
      .expect(201);
    expect(await t.prisma.screenVisit.count()).toBe(0);

    await consent(true);
    await as(patient).post('/me/analytics').send({ visits }).expect(202);
    const exported = await as(patient).get('/me/export').expect(200);
    expect(JSON.parse(exported.text).analytics).toEqual([
      { day: today, screen: '/tabs/calendari', count: 1 },
    ]);
    await as(patient).delete('/me').send({ password: PASSWORD }).expect(204);
    expect(await t.prisma.screenVisit.count()).toBe(0);
  });

  it('purges visits older than 12 months', async () => {
    const day = (date: string) => toDateColumn(date);
    await t.prisma.screenVisit.createMany({
      data: [
        { userId: patient.id, day: day('2025-11-28'), screen: '/', count: 1 },
        { userId: patient.id, day: day('2025-11-29'), screen: '/', count: 1 },
        { userId: patient.id, day: day('2026-11-28'), screen: '/', count: 1 },
      ],
    });
    const deleted = await t.app.get(AnalyticsService).purge(new Date('2026-11-29T10:00:00+01:00'));
    expect(deleted).toBe(1);
    expect(await t.prisma.screenVisit.count()).toBe(2);
  });

  it('shows only aggregates in the metrics, scoped like the rest', async () => {
    const other = await createUser(t.app, t.prisma, { email: 'pau@example.test' });
    await t.prisma.screenVisit.createMany({
      data: [
        { userId: patient.id, day: toDateColumn(today), screen: '/tabs/exercicis', count: 5 },
        {
          userId: patient.id,
          day: toDateColumn(addLocalDays(today, -1)),
          screen: '/tabs/xat',
          count: 2,
        },
        { userId: other.id, day: toDateColumn(today), screen: '/tabs/exercicis', count: 1 },
      ],
    });
    const all = await as(admin).get('/bo/metrics').expect(200);
    expect(all.body.usage).toEqual({
      activeUsers: 2,
      averageActiveDays: 1.5,
      screens: [
        { screen: '/tabs/exercicis', views: 6, users: 2 },
        { screen: '/tabs/xat', views: 2, users: 1 },
      ],
    });
    const own = await as(physio).get('/bo/metrics').expect(200);
    expect(own.body.usage.activeUsers).toBe(1);
    expect(own.body.usage.screens[0]).toEqual({ screen: '/tabs/exercicis', views: 5, users: 1 });
  });
});
