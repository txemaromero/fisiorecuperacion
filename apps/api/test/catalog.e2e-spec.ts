import { randomUUID } from 'node:crypto';
import type { ContentStatus } from '@e-rehab/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildSearchText } from '../src/catalog/search-text';
import type { User } from '../src/generated/prisma/client';
import { createUser, tokenFor } from './utils/fixtures';
import { createTestApp, resetDatabase, type TestApp } from './utils/test-app';

const WEBM = Buffer.concat([
  Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81]),
  Buffer.alloc(200, 1),
]);
const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(100, 2),
]);
const vtt = (text: string) =>
  Buffer.from(['WEBVTT', '', '00:00.000 --> 00:02.000', text, ''].join('\n'), 'utf8');

describe('Catalog (e2e)', () => {
  let t: TestApp;
  let editor: User;
  let physio: User;
  const http = () => request(t.app.getHttpServer());
  const as = (user: User) => ({
    get: (url: string) =>
      http()
        .get(url)
        .set('Authorization', `Bearer ${tokenFor(t.app, user)}`),
    post: (url: string) =>
      http()
        .post(url)
        .set('Authorization', `Bearer ${tokenFor(t.app, user)}`),
    patch: (url: string) =>
      http()
        .patch(url)
        .set('Authorization', `Bearer ${tokenFor(t.app, user)}`),
    put: (url: string) =>
      http()
        .put(url)
        .set('Authorization', `Bearer ${tokenFor(t.app, user)}`),
    delete: (url: string) =>
      http()
        .delete(url)
        .set('Authorization', `Bearer ${tokenFor(t.app, user)}`),
  });
  const audits = (action: string) => t.prisma.auditLog.count({ where: { action } });

  beforeAll(async () => {
    t = await createTestApp();
  });

  afterAll(async () => {
    await t?.close();
  });

  beforeEach(async () => {
    await resetDatabase(t.prisma);
    editor = await createUser(t.app, t.prisma, {
      email: 'editor@example.test',
      role: 'CONTENT_EDITOR',
    });
    physio = await createUser(t.app, t.prisma, { email: 'fisio@example.test', role: 'PHYSIO' });
  });

  // ---------------------------------------------------------------------------
  // Dades directes a la BD (el flux editorial es prova més avall per l'API)
  // ---------------------------------------------------------------------------

  async function zone(slug: string, name: string, order = 0) {
    return t.prisma.bodyZone.create({
      data: {
        slug,
        name: { ca: name },
        svgRegionIds: ['knee-l', 'knee-r'],
        view: 'FRONT',
        cocreationGroup: 'EEII',
        order,
        searchText: buildSearchText({ ca: name }, slug),
      },
    });
  }

  async function exercise(title: string, status: ContentStatus = 'PUBLISHED', extra = {}) {
    return t.prisma.exercise.create({
      data: {
        title: { ca: title },
        description: { ca: `Descripció de ${title}` },
        precautions: { ca: 'Atura’t si fa mal.' },
        defaultLoad: { sets: 3, reps: 10, restSec: 30, perWeek: 5 },
        searchText: buildSearchText({ ca: title }),
        status,
        authorId: editor.id,
        ...(status === 'PUBLISHED' && { validatedById: physio.id }),
        ...extra,
      },
    });
  }

  async function treatment(
    zoneId: string,
    name: string,
    pathology: string,
    exercises: { id: string }[],
    status: ContentStatus = 'PUBLISHED',
    phase: number | null = null,
  ) {
    const zoneRow = await t.prisma.bodyZone.findUniqueOrThrow({ where: { id: zoneId } });
    return t.prisma.treatment.create({
      data: {
        zoneId,
        name: { ca: name },
        pathology: { ca: pathology },
        description: { ca: `Tractament: ${name}` },
        phase,
        searchText: buildSearchText({ ca: name }, { ca: pathology }, zoneRow.name as object),
        status,
        authorId: editor.id,
        exercises: { create: exercises.map((e, order) => ({ exerciseId: e.id, order })) },
      },
    });
  }

  describe('public catalog: only PUBLISHED content', () => {
    it('lists zones with visible treatments and groups treatments by pathology and phase', async () => {
      const genoll = await zone('genoll', 'Genoll', 1);
      const maluc = await zone('maluc', 'Maluc', 2);
      const colze = await zone('colze', 'Colze', 3);
      const [a, b, hidden] = await Promise.all([
        exercise('Flexió de genoll'),
        exercise('Extensió de genoll'),
        exercise('Exercici en esborrany', 'DRAFT'),
      ]);
      await treatment(
        genoll.id,
        'Pròtesi de genoll (Fase 2)',
        'Pròtesi de genoll',
        [b],
        'PUBLISHED',
        2,
      );
      await treatment(
        genoll.id,
        'Pròtesi de genoll (Fase 1)',
        'Pròtesi de genoll',
        [a, hidden],
        'PUBLISHED',
        1,
      );
      await treatment(genoll.id, 'Quist de Baker', 'Quist de Baker', [a]);
      await treatment(genoll.id, 'Artrosi (en revisió)', 'Artrosi', [a], 'IN_REVIEW');
      await treatment(maluc.id, 'Maluc arxivat', 'Artrosi de maluc', [a], 'ARCHIVED');
      // Publicat però sense cap exercici publicat: tampoc es veu.
      await treatment(colze.id, 'Colze sense exercicis', 'Epicondilitis', [hidden]);

      const zones = await http().get('/catalog/zones').expect(200);
      expect(zones.body).toHaveLength(1);
      expect(zones.body[0]).toMatchObject({ slug: 'genoll', name: 'Genoll', treatmentCount: 3 });

      const res = await http().get('/catalog/zones/genoll/treatments').expect(200);
      expect(res.body.groups).toEqual([
        {
          pathology: 'Pròtesi de genoll',
          treatments: [
            expect.objectContaining({
              name: 'Pròtesi de genoll (Fase 1)',
              phase: 1,
              exerciseCount: 1,
            }),
            expect.objectContaining({
              name: 'Pròtesi de genoll (Fase 2)',
              phase: 2,
              exerciseCount: 1,
            }),
          ],
        },
        {
          pathology: 'Quist de Baker',
          treatments: [expect.objectContaining({ name: 'Quist de Baker', phase: null })],
        },
      ]);
      await http().get('/catalog/zones/maluc/treatments').expect(404);
      await http().get('/catalog/zones/colze/treatments').expect(404);
    });

    it('shows a published treatment with only its published exercises, in order', async () => {
      const genoll = await zone('genoll', 'Genoll');
      const first = await exercise('Primer', 'PUBLISHED', {
        videoUrl: 'https://videos.example.org/primer.mp4',
        videoLicense: 'CC BY 4.0',
      });
      const draft = await exercise('Encara no', 'DRAFT');
      const second = await exercise('Segon');
      const published = await treatment(
        genoll.id,
        'Pròtesi (Fase 1)',
        'Pròtesi',
        [first, draft, second],
        'PUBLISHED',
        1,
      );
      const archived = await treatment(genoll.id, 'Antic', 'Pròtesi', [first], 'ARCHIVED');

      const res = await http().get(`/catalog/treatments/${published.id}`).expect(200);
      expect(res.body).toMatchObject({
        name: 'Pròtesi (Fase 1)',
        phase: 1,
        zone: { slug: 'genoll', name: 'Genoll' },
      });
      expect(res.body.exercises.map((e: { title: string }) => e.title)).toEqual([
        'Primer',
        'Segon',
      ]);
      expect(res.body.exercises[0]).toMatchObject({
        load: { sets: 3, reps: 10, restSec: 30, perWeek: 5 },
        video: { url: 'https://videos.example.org/primer.mp4' },
        videoLicense: 'CC BY 4.0',
        thumbnailUrl: null,
      });
      expect(res.body.exercises[1].video).toBeNull();

      await http().get(`/catalog/treatments/${archived.id}`).expect(404);
      await http().get('/catalog/treatments/not-a-uuid').expect(404);
    });

    it('searches zones, treatments and exercises ignoring accents and case', async () => {
      const genoll = await zone('genoll', 'Genoll');
      const ex = await exercise('Elevació de cama estirada');
      await treatment(
        genoll.id,
        'Pròtesi de genoll (Fase 1)',
        'Pròtesi de genoll',
        [ex],
        'PUBLISHED',
        1,
      );
      await treatment(genoll.id, 'Tendinopatia del tendó rotulià', 'Tendinopatia', [ex]);
      await treatment(genoll.id, 'Pròtesi esborrany', 'Pròtesi de genoll', [ex], 'DRAFT');

      const protesi = await http().get('/catalog/search?q=protesi').expect(200);
      expect(protesi.body.treatments.map((x: { name: string }) => x.name)).toEqual([
        'Pròtesi de genoll (Fase 1)',
      ]);

      const tendo = await http().get('/catalog/search?q=TENDO ROTULIA').expect(200);
      expect(tendo.body.treatments).toHaveLength(1);

      // El nom de la zona també troba els seus tractaments.
      const knee = await http().get('/catalog/search?q=genoll').expect(200);
      expect(knee.body.zones.map((z: { slug: string }) => z.slug)).toEqual(['genoll']);
      expect(knee.body.treatments).toHaveLength(2);

      const exercises = await http().get('/catalog/search?q=elevacio').expect(200);
      expect(exercises.body.exercises).toEqual([
        {
          id: ex.id,
          title: 'Elevació de cama estirada',
          treatments: expect.arrayContaining([
            expect.objectContaining({ name: 'Pròtesi de genoll (Fase 1)' }),
          ]),
        },
      ]);

      const short = await http().get('/catalog/search?q=g').expect(200);
      expect(short.body).toMatchObject({ zones: [], treatments: [], exercises: [] });
      const wildcard = await http().get('/catalog/search?q=%25%25').expect(200);
      expect(wildcard.body.treatments).toEqual([]);
    });
  });

  describe('editorial workflow (cocreation)', () => {
    it('needs a different professional to validate before publishing', async () => {
      const genoll = await zone('genoll', 'Genoll');
      const zones = await as(physio).get('/bo/catalog/zones').expect(200);
      expect(zones.body).toHaveLength(1);

      const ex = await as(editor)
        .post('/bo/catalog/exercises')
        .send({
          title: { ca: 'Esquat a la paret' },
          description: { ca: 'Recolza l’esquena a la paret i baixa a poc a poc.' },
          precautions: { ca: 'No passis de 90 graus.' },
          defaultLoad: { sets: 3, reps: 12, restSec: 45, perWeek: 4 },
          tags: ['quàdriceps'],
        })
        .expect(201);
      expect(ex.body).toMatchObject({
        status: 'DRAFT',
        author: { id: editor.id },
        validatedBy: null,
      });

      const tr = await as(editor)
        .post('/bo/catalog/treatments')
        .send({
          zoneId: genoll.id,
          pathology: { ca: 'Artrosi de genoll' },
          name: { ca: 'Exercici terapèutic artrosi de genoll' },
          description: { ca: 'Programa progressiu.' },
          sources: '- Guia de pràctica clínica (exemple)',
        })
        .expect(201);
      await as(editor)
        .put(`/bo/catalog/treatments/${tr.body.id}/exercises`)
        .send({ exerciseIds: [ex.body.id] })
        .expect(200);

      const move = (entity: string, id: string, to: ContentStatus, actor = editor) =>
        as(actor)
          .post(`/bo/catalog/${entity}/${id}/transition`)
          .send({ to, comment: `→ ${to}` });

      // Publicar directament no és possible.
      const direct = await move('exercises', ex.body.id, 'PUBLISHED').expect(409);
      expect(direct.body.code).toBe('INVALID_TRANSITION');

      await move('exercises', ex.body.id, 'IN_REVIEW').expect(200);
      const self = await move('exercises', ex.body.id, 'VALIDATED').expect(403);
      expect(self.body.code).toBe('SELF_VALIDATION');
      const validated = await move('exercises', ex.body.id, 'VALIDATED', physio).expect(200);
      expect(validated.body).toMatchObject({ status: 'VALIDATED', validatedBy: { id: physio.id } });
      await move('exercises', ex.body.id, 'PUBLISHED', physio).expect(403);
      await move('exercises', ex.body.id, 'PUBLISHED').expect(200);

      // Un tractament sense cap exercici publicat no es pot publicar; amb l'exercici publicat, sí.
      await move('treatments', tr.body.id, 'IN_REVIEW').expect(200);
      await move('treatments', tr.body.id, 'VALIDATED', physio).expect(200);
      await t.prisma.exercise.update({ where: { id: ex.body.id }, data: { status: 'ARCHIVED' } });
      const incomplete = await move('treatments', tr.body.id, 'PUBLISHED').expect(409);
      expect(incomplete.body.code).toBe('CONTENT_INCOMPLETE');
      await t.prisma.exercise.update({ where: { id: ex.body.id }, data: { status: 'PUBLISHED' } });
      await move('treatments', tr.body.id, 'PUBLISHED').expect(200);

      const visible = await http().get(`/catalog/treatments/${tr.body.id}`).expect(200);
      expect(visible.body.exercises.map((e: { title: string }) => e.title)).toEqual([
        'Esquat a la paret',
      ]);

      // Publicat: no s'edita. Retirar-lo a esborrany l'amaga i n'esborra la validació.
      const edit = await as(editor)
        .patch(`/bo/catalog/treatments/${tr.body.id}`)
        .send({ name: { ca: 'Canvi' } })
        .expect(409);
      expect(edit.body.code).toBe('CONTENT_NOT_EDITABLE');
      const back = await move('treatments', tr.body.id, 'DRAFT').expect(200);
      expect(back.body).toMatchObject({ status: 'DRAFT', validatedBy: null });
      await http().get(`/catalog/treatments/${tr.body.id}`).expect(404);

      const history = await as(physio)
        .get(`/bo/catalog/treatments/${tr.body.id}/history`)
        .expect(200);
      expect(history.body.map((e: { to: string }) => e.to)).toEqual([
        'IN_REVIEW',
        'VALIDATED',
        'PUBLISHED',
        'DRAFT',
      ]);
      expect(history.body[1]).toMatchObject({ actor: { id: physio.id }, comment: '→ VALIDATED' });
      // 3 transicions de l'exercici + 4 del tractament (els intents rebutjats no compten).
      expect(await t.prisma.auditLog.count({ where: { action: 'catalog.transition' } })).toBe(7);
    });

    it('keeps the catalog management away from patients and physios', async () => {
      const patient = await createUser(t.app, t.prisma, { email: 'pau@example.test' });
      await as(patient).get('/bo/catalog/zones').expect(403);
      await as(physio)
        .post('/bo/catalog/zones')
        .send({
          slug: 'peu',
          name: { ca: 'Peu' },
          svgRegionIds: [],
          view: 'BOTH',
          cocreationGroup: 'EEII',
        })
        .expect(403);
      await http().get('/bo/catalog/zones').expect(401);
    });

    it('validates the content and keeps zone slugs unique', async () => {
      const body = {
        slug: 'peu',
        name: { ca: 'Peu' },
        svgRegionIds: ['foot-l'],
        view: 'BOTH',
        cocreationGroup: 'EEII',
      };
      await as(editor).post('/bo/catalog/zones').send(body).expect(201);
      const dup = await as(editor).post('/bo/catalog/zones').send(body).expect(409);
      expect(dup.body.code).toBe('CONFLICT');
      const invalid = await as(editor)
        .post('/bo/catalog/zones')
        .send({ ...body, slug: 'Amb Espais', name: { es: 'sin catalán' } })
        .expect(400);
      expect(Object.keys(invalid.body.details.fields)).toEqual(
        expect.arrayContaining(['slug', 'name.ca']),
      );
      await as(editor)
        .post('/bo/catalog/exercises')
        .send({
          title: { ca: 'Vídeo extern sense llicència' },
          description: { ca: '' },
          precautions: { ca: '' },
          defaultLoad: {},
          videoUrl: 'https://videos.example.org/x.mp4',
        })
        .expect(400);
    });
  });

  describe('media uploads (local storage)', () => {
    async function upload(kind: 'VIDEO' | 'IMAGE' | 'SUBTITLE', mimeType: string, content: Buffer) {
      const requested = await as(editor)
        .post('/bo/media/uploads')
        .send({ kind, mimeType, sizeBytes: content.length })
        .expect(201);
      const { upload: target, asset } = requested.body;
      expect(target).toMatchObject({ method: 'PUT', headers: { 'Content-Type': mimeType } });
      await http().put(target.url).set('Content-Type', mimeType).send(content).expect(204);
      return { asset, target };
    }

    it('uploads a video, checks its real type and serves it with range requests', async () => {
      const { asset } = await upload('VIDEO', 'video/webm', WEBM);
      const ready = await as(editor).post(`/bo/media/${asset.id}/complete`).expect(200);
      expect(ready.body).toMatchObject({ status: 'READY', sizeBytes: WEBM.length, kind: 'VIDEO' });

      const genoll = await zone('genoll', 'Genoll');
      const ex = await exercise('Amb vídeo', 'PUBLISHED', { videoAssetId: asset.id });
      const tr = await treatment(genoll.id, 'Amb vídeo', 'Prova', [ex]);
      const detail = await http().get(`/catalog/treatments/${tr.id}`).expect(200);
      const video = detail.body.exercises[0].video;
      expect(video).toMatchObject({
        mimeType: 'video/webm',
        url: expect.stringMatching(/^\/media\//),
      });

      const full = await http().get(video.url).buffer(true).expect(200);
      expect(full.headers['content-type']).toBe('video/webm');
      expect(Buffer.compare(full.body as Buffer, WEBM)).toBe(0);
      const partial = await http().get(video.url).set('Range', 'bytes=0-3').expect(206);
      expect(partial.headers['content-range']).toBe(`bytes 0-3/${WEBM.length}`);

      const tampered = video.url.replace(/sig=[^&]+/, 'sig=AAAA');
      await http().get(tampered).expect(403);
    });

    it('gives the CMS signed preview URLs of the uploaded files (only in the detail)', async () => {
      const { asset } = await upload('VIDEO', 'video/webm', WEBM);
      await as(editor).post(`/bo/media/${asset.id}/complete`).expect(200);
      const created = await as(editor)
        .post('/bo/catalog/exercises')
        .send({
          title: { ca: 'Amb previsualització' },
          description: { ca: '' },
          precautions: { ca: '' },
          defaultLoad: {},
          videoAssetId: asset.id,
        })
        .expect(201);
      expect(created.body.preview).toEqual({
        videoUrl: expect.stringMatching(/^\/media\/.+sig=/),
        videoMimeType: 'video/webm',
        thumbnailUrl: null,
        subtitles: [],
      });
      const detail = await as(editor).get(`/bo/catalog/exercises/${created.body.id}`).expect(200);
      await http().get(detail.body.preview.videoUrl).expect(200);
      const list = await as(editor).get('/bo/catalog/exercises').expect(200);
      expect(
        list.body.find((e: { id: string }) => e.id === created.body.id).preview,
      ).toBeUndefined();
    });

    it('uploads WebVTT subtitles, checks the whole file and serves them as text/vtt', async () => {
      const CA = vtt('Aixeca els talons a poc a poc');
      const ca = await upload('SUBTITLE', 'text/vtt', CA);
      const ready = await as(editor).post(`/bo/media/${ca.asset.id}/complete`).expect(200);
      expect(ready.body).toMatchObject({ status: 'READY', kind: 'SUBTITLE', sizeBytes: CA.length });
      const row = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: ca.asset.id } });
      expect(row.key).toMatch(/^catalog\/subtitles\/[0-9a-f-]+\.vtt$/);

      // Comença com un WebVTT però el text no és UTF-8, o és un PNG disfressat: rebutjats.
      const broken = await upload('SUBTITLE', 'text/vtt', Buffer.concat([CA, Buffer.from([0xff])]));
      const brokenRes = await as(editor).post(`/bo/media/${broken.asset.id}/complete`).expect(422);
      expect(brokenRes.body.details).toEqual({ declared: 'text/vtt', detected: 'text/vtt' });
      const disguised = await upload('SUBTITLE', 'text/vtt', PNG);
      const disguisedRes = await as(editor)
        .post(`/bo/media/${disguised.asset.id}/complete`)
        .expect(422);
      expect(disguisedRes.body.details).toEqual({ declared: 'text/vtt', detected: 'image/png' });

      // Mida fixa de 512 kB i només el tipus text/vtt.
      const tooBig = await as(editor)
        .post('/bo/media/uploads')
        .send({ kind: 'SUBTITLE', mimeType: 'text/vtt', sizeBytes: 512 * 1024 + 1 })
        .expect(400);
      expect(tooBig.body.message).toContain('512 kB');
      for (const [kind, mimeType] of [
        ['SUBTITLE', 'text/plain'],
        ['VIDEO', 'text/vtt'],
      ]) {
        await as(editor)
          .post('/bo/media/uploads')
          .send({ kind, mimeType, sizeBytes: 10 })
          .expect(400);
      }

      const es = await upload('SUBTITLE', 'text/vtt', vtt('Levanta los talones despacio'));
      await as(editor).post(`/bo/media/${es.asset.id}/complete`).expect(200);
      const video = await upload('VIDEO', 'video/webm', WEBM);
      await as(editor).post(`/bo/media/${video.asset.id}/complete`).expect(200);
      const body = {
        title: { ca: 'Amb subtítols' },
        description: { ca: '' },
        precautions: { ca: '' },
        defaultLoad: {},
        videoAssetId: video.asset.id,
      };
      // Un vídeo no és un subtítol, i cada idioma només un cop.
      await as(editor)
        .post('/bo/catalog/exercises')
        .send({ ...body, subtitles: [{ locale: 'ca', assetId: video.asset.id }] })
        .expect(400);
      await as(editor)
        .post('/bo/catalog/exercises')
        .send({
          ...body,
          subtitles: [
            { locale: 'ca', assetId: ca.asset.id },
            { locale: 'ca', assetId: es.asset.id },
          ],
        })
        .expect(400);
      const created = await as(editor)
        .post('/bo/catalog/exercises')
        .send({
          ...body,
          subtitles: [
            { locale: 'es', assetId: es.asset.id },
            { locale: 'ca', assetId: ca.asset.id },
          ],
        })
        .expect(201);
      expect(created.body.subtitles).toEqual([
        { locale: 'ca', assetId: ca.asset.id },
        { locale: 'es', assetId: es.asset.id },
      ]);
      expect(created.body.preview.subtitles).toEqual([
        { locale: 'ca', url: expect.stringMatching(/^\/media\/.+sig=/) },
        { locale: 'es', url: expect.stringMatching(/^\/media\/.+sig=/) },
      ]);

      // Una llista nova substitueix l'anterior; si no se n'envia cap, no es toquen.
      const id = created.body.id as string;
      const edited = await as(editor)
        .patch(`/bo/catalog/exercises/${id}`)
        .send({ subtitles: [{ locale: 'es', assetId: es.asset.id }] })
        .expect(200);
      expect(edited.body.subtitles).toEqual([{ locale: 'es', assetId: es.asset.id }]);
      const untouched = await as(editor)
        .patch(`/bo/catalog/exercises/${id}`)
        .send({ tags: ['talons'] })
        .expect(200);
      expect(untouched.body.subtitles).toEqual([{ locale: 'es', assetId: es.asset.id }]);

      // La vista pública dona tots els idiomes, en ordre, amb URL signada.
      await t.prisma.exercise.update({
        where: { id },
        data: {
          status: 'PUBLISHED',
          validatedById: physio.id,
          subtitles: { create: { locale: 'ca', assetId: ca.asset.id } },
        },
      });
      const pub = await http().get(`/catalog/exercises/${id}`).set('Accept-Language', 'es');
      expect(pub.status).toBe(200);
      expect(pub.body.subtitles).toEqual([
        {
          locale: 'ca',
          mimeType: 'text/vtt',
          assetId: ca.asset.id,
          sizeBytes: CA.length,
          url: expect.stringMatching(/^\/media\/.+sig=/),
        },
        expect.objectContaining({ locale: 'es', assetId: es.asset.id }),
      ]);
      const served = await http().get(pub.body.subtitles[0].url).expect(200);
      expect(served.headers['content-type']).toBe('text/vtt; charset=utf-8');
      expect(served.headers['x-content-type-options']).toBe('nosniff');
      expect(served.text).toContain('Aixeca els talons');
    });

    it('rejects and deletes files whose content does not match the declared type', async () => {
      const fake = Buffer.from('<script>alert(1)</script>'.padEnd(300, ' '));
      const { asset } = await upload('VIDEO', 'video/mp4', fake);
      const res = await as(editor).post(`/bo/media/${asset.id}/complete`).expect(422);
      expect(res.body).toMatchObject({
        code: 'MEDIA_REJECTED',
        details: { declared: 'video/mp4', detected: null },
      });
      const row = await t.prisma.mediaAsset.findUniqueOrThrow({ where: { id: asset.id } });
      expect(row.status).toBe('REJECTED');
      // Ja no es pot fer servir en un exercici.
      await as(editor)
        .post('/bo/catalog/exercises')
        .send({
          title: { ca: 'x' },
          description: { ca: '' },
          precautions: { ca: '' },
          defaultLoad: {},
          videoAssetId: asset.id,
        })
        .expect(400);
    });

    it('enforces the allowed types and the size limits', async () => {
      await as(editor)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/svg+xml', sizeBytes: 10 })
        .expect(400);
      await as(editor)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 50_000 })
        .expect(400);

      // El límit es comprova també en pujar (no es pot confiar en la mida declarada).
      const requested = await as(editor)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 100 })
        .expect(201);
      const { url } = requested.body.upload;
      await http().put(url).set('Content-Type', 'image/jpeg').send(PNG).expect(400);
      await http()
        .put(url)
        .set('Content-Type', 'image/png')
        .send(Buffer.concat([PNG, Buffer.alloc(20_000)]))
        .expect(413);
      await http().put(url).set('Content-Type', 'image/png').send(PNG).expect(204);
      await as(editor).post(`/bo/media/${requested.body.asset.id}/complete`).expect(200);
      // Un cop confirmat, el token ja no permet sobreescriure'l.
      await http().put(url).set('Content-Type', 'image/png').send(PNG).expect(400);

      await as(physio)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: 10 })
        .expect(403);
    });
  });

  describe('catalog management (RF-BO-6)', () => {
    const newTreatment = (zoneId: string) => ({
      zoneId,
      pathology: { ca: 'Tendinopatia' },
      name: { ca: 'Tendinopatia rotuliana' },
      description: { ca: 'Càrrega progressiva.' },
      phase: 1,
      tags: ['tendó'],
    });
    const newExercise = (extra: Record<string, unknown> = {}) => ({
      title: { ca: 'Pont de glutis' },
      description: { ca: 'Estirat panxa enlaire, aixeca el maluc.' },
      precautions: { ca: '' },
      defaultLoad: { sets: 2, reps: 10 },
      ...extra,
    });

    it('renames zones (reindexing their treatments) and deletes only the empty ones', async () => {
      const genoll = await zone('genoll', 'Genoll', 1);
      const maluc = await zone('maluc', 'Maluc', 2);
      await treatment(genoll.id, 'Pròtesi (Fase 1)', 'Pròtesi', [await exercise('Flexió')]);

      const renamed = await as(editor)
        .patch(`/bo/catalog/zones/${genoll.id}`)
        .send({ name: { ca: 'Articulació del genoll', es: 'Rodilla' }, order: 5 })
        .expect(200);
      expect(renamed.body).toMatchObject({
        slug: 'genoll',
        name: { ca: 'Articulació del genoll', es: 'Rodilla' },
        order: 5,
      });
      // El nom nou de la zona també troba els seus tractaments a la cerca pública.
      const found = await http().get('/catalog/search?q=articulacio').expect(200);
      expect(found.body.zones.map((z: { slug: string }) => z.slug)).toEqual(['genoll']);
      expect(found.body.treatments.map((x: { name: string }) => x.name)).toEqual([
        'Pròtesi (Fase 1)',
      ]);

      // Canviar només l'slug no toca els tractaments, però manté l'slug únic.
      await as(editor).patch(`/bo/catalog/zones/${genoll.id}`).send({ slug: 'maluc' }).expect(409);
      const reslugged = await as(editor)
        .patch(`/bo/catalog/zones/${genoll.id}`)
        .send({ slug: 'genoll-i-cama' })
        .expect(200);
      expect(reslugged.body).toMatchObject({ slug: 'genoll-i-cama', name: { es: 'Rodilla' } });
      await as(editor).patch(`/bo/catalog/zones/${randomUUID()}`).send({ order: 1 }).expect(404);
      await as(editor).patch('/bo/catalog/zones/no-es-un-uuid').send({ order: 1 }).expect(404);
      await as(physio).patch(`/bo/catalog/zones/${maluc.id}`).send({ order: 1 }).expect(403);

      const busy = await as(editor).delete(`/bo/catalog/zones/${genoll.id}`).expect(409);
      expect(busy.body.code).toBe('CONFLICT');
      await as(physio).delete(`/bo/catalog/zones/${maluc.id}`).expect(403);
      await as(editor).delete(`/bo/catalog/zones/${maluc.id}`).expect(204);
      await as(editor).delete(`/bo/catalog/zones/${maluc.id}`).expect(404);
      const zones = await as(physio).get('/bo/catalog/zones').expect(200);
      expect(zones.body.map((z: { slug: string }) => z.slug)).toEqual(['genoll-i-cama']);

      expect(await audits('catalog.zone.update')).toBe(2);
      expect(await audits('catalog.zone.delete')).toBe(1);
    });

    it('filters, edits and deletes draft treatments', async () => {
      const genoll = await zone('genoll', 'Genoll', 1);
      const maluc = await zone('maluc', 'Maluc', 2);
      const ex = await exercise('Flexió');
      const published = await treatment(genoll.id, 'Publicat', 'Artrosi', [ex]);
      const created = await as(editor)
        .post('/bo/catalog/treatments')
        .send(newTreatment(genoll.id))
        .expect(201);
      await as(editor).post('/bo/catalog/treatments').send(newTreatment(randomUUID())).expect(404);

      const drafts = await as(physio).get('/bo/catalog/treatments?status=DRAFT').expect(200);
      expect(drafts.body.map((x: { id: string }) => x.id)).toEqual([created.body.id]);
      const inGenoll = await as(physio)
        .get(`/bo/catalog/treatments?zoneId=${genoll.id}`)
        .expect(200);
      expect(inGenoll.body.map((x: { id: string }) => x.id).sort()).toEqual(
        [published.id, created.body.id].sort(),
      );
      const inMaluc = await as(physio).get(`/bo/catalog/treatments?zoneId=${maluc.id}`).expect(200);
      expect(inMaluc.body).toEqual([]);

      // Canvi de zona, nom i etiquetes: la cerca es recalcula amb el que no canvia (la patologia).
      const moved = await as(editor)
        .patch(`/bo/catalog/treatments/${created.body.id}`)
        .send({
          zoneId: maluc.id,
          name: { ca: 'Tendinopatia glútia' },
          description: { ca: 'Nova descripció' },
          tags: ['glutis'],
          order: 2,
          sources: '- Font (exemple)',
        })
        .expect(200);
      expect(moved.body).toMatchObject({
        zoneId: maluc.id,
        name: { ca: 'Tendinopatia glútia' },
        pathology: { ca: 'Tendinopatia' },
        description: { ca: 'Nova descripció' },
        tags: ['glutis'],
        order: 2,
        phase: 1,
        sources: '- Font (exemple)',
      });
      const row = await t.prisma.treatment.findUniqueOrThrow({ where: { id: created.body.id } });
      expect(row.searchText).toBe(
        buildSearchText({ ca: 'Tendinopatia glútia' }, { ca: 'Tendinopatia' }, ['glutis'], {
          ca: 'Maluc',
        }),
      );
      await as(editor)
        .patch(`/bo/catalog/treatments/${created.body.id}`)
        .send({ zoneId: randomUUID() })
        .expect(404);
      await as(editor).patch(`/bo/catalog/treatments/${randomUUID()}`).send({}).expect(404);
      await as(physio).get('/bo/catalog/treatments/no-es-un-uuid').expect(404);

      // Exercicis: han d'existir, i el tractament ha de ser un esborrany.
      await as(editor)
        .put(`/bo/catalog/treatments/${created.body.id}/exercises`)
        .send({ exerciseIds: [ex.id, randomUUID()] })
        .expect(404);
      const locked = await as(editor)
        .put(`/bo/catalog/treatments/${published.id}/exercises`)
        .send({ exerciseIds: [ex.id] })
        .expect(409);
      expect(locked.body.code).toBe('CONTENT_NOT_EDITABLE');

      // Només s'esborren els esborranys que no s'han publicat mai.
      await as(physio).delete(`/bo/catalog/treatments/${created.body.id}`).expect(403);
      await as(editor).delete(`/bo/catalog/treatments/${published.id}`).expect(409);
      await t.prisma.treatment.update({
        where: { id: published.id },
        data: { status: 'DRAFT', publishedAt: new Date() },
      });
      const once = await as(editor).delete(`/bo/catalog/treatments/${published.id}`).expect(409);
      expect(once.body.code).toBe('CONTENT_NOT_EDITABLE');
      await as(editor).delete(`/bo/catalog/treatments/${created.body.id}`).expect(204);
      await as(editor).get(`/bo/catalog/treatments/${created.body.id}`).expect(404);

      expect(await audits('catalog.treatment.update')).toBe(1);
      expect(await audits('catalog.treatment.delete')).toBe(1);
    });

    it('edits and deletes draft exercises, keeping the external video licence rule', async () => {
      const created = await as(editor)
        .post('/bo/catalog/exercises')
        .send(
          newExercise({
            videoUrl: 'https://videos.example.org/pont.mp4',
            videoLicense: 'CC BY 4.0',
          }),
        )
        .expect(201);
      const id = created.body.id as string;

      // La llicència ja desada serveix per a un vídeo extern nou.
      const edited = await as(editor)
        .patch(`/bo/catalog/exercises/${id}`)
        .send({
          title: { ca: 'Pont de glutis a una cama' },
          description: { ca: 'Amb una cama estirada.' },
          precautions: { ca: 'Sense arquejar l’esquena.' },
          defaultLoad: { sets: 3, reps: 8 },
          tags: ['glutis'],
          videoUrl: 'https://videos.example.org/pont-v2.mp4',
        })
        .expect(200);
      expect(edited.body).toMatchObject({
        title: { ca: 'Pont de glutis a una cama' },
        precautions: { ca: 'Sense arquejar l’esquena.' },
        defaultLoad: { sets: 3, reps: 8 },
        tags: ['glutis'],
        videoUrl: 'https://videos.example.org/pont-v2.mp4',
        videoLicense: 'CC BY 4.0',
        preview: { videoUrl: null, videoMimeType: null, thumbnailUrl: null },
      });
      const row = await t.prisma.exercise.findUniqueOrThrow({ where: { id } });
      expect(row.searchText).toBe(buildSearchText({ ca: 'Pont de glutis a una cama' }, ['glutis']));

      // Sense llicència, un vídeo extern no s'accepta; tampoc un fitxer que no existeix.
      const bare = await as(editor).post('/bo/catalog/exercises').send(newExercise()).expect(201);
      await as(editor)
        .patch(`/bo/catalog/exercises/${bare.body.id}`)
        .send({ videoUrl: 'https://videos.example.org/x.mp4' })
        .expect(400);
      await as(editor)
        .patch(`/bo/catalog/exercises/${bare.body.id}`)
        .send({ thumbnailAssetId: randomUUID() })
        .expect(400);

      const published = await exercise('Publicat');
      const drafts = await as(physio).get('/bo/catalog/exercises?status=DRAFT').expect(200);
      expect(drafts.body.map((e: { id: string }) => e.id)).toEqual([id, bare.body.id]);
      const locked = await as(editor)
        .patch(`/bo/catalog/exercises/${published.id}`)
        .send({ tags: [] })
        .expect(409);
      expect(locked.body.code).toBe('CONTENT_NOT_EDITABLE');
      await as(editor).patch(`/bo/catalog/exercises/${randomUUID()}`).send({}).expect(404);
      await as(physio).get('/bo/catalog/exercises/no-es-un-uuid').expect(404);

      await as(editor).delete(`/bo/catalog/exercises/${published.id}`).expect(409);
      await as(physio).delete(`/bo/catalog/exercises/${id}`).expect(403);
      await as(editor).delete(`/bo/catalog/exercises/${id}`).expect(204);
      await as(editor).get(`/bo/catalog/exercises/${id}`).expect(404);

      expect(await audits('catalog.exercise.update')).toBe(1);
      expect(await audits('catalog.exercise.delete')).toBe(1);
    });

    it('answers 404 for unknown content in the editorial workflow', async () => {
      const ex = await exercise('Esborrany', 'DRAFT');
      await as(editor)
        .post(`/bo/catalog/treatments/${randomUUID()}/transition`)
        .send({ to: 'IN_REVIEW' })
        .expect(404);
      await as(editor)
        .post('/bo/catalog/exercises/no-es-un-uuid/transition')
        .send({ to: 'IN_REVIEW' })
        .expect(404);
      await as(editor)
        .post(`/bo/catalog/zones/${ex.id}/transition`)
        .send({ to: 'IN_REVIEW' })
        .expect(404);
      await as(physio).get(`/bo/catalog/zones/${ex.id}/history`).expect(404);

      const none = await as(physio).get(`/bo/catalog/exercises/${ex.id}/history`).expect(200);
      expect(none.body).toEqual([]);
      const invalid = await as(physio)
        .get('/bo/catalog/exercises/no-es-un-uuid/history')
        .expect(200);
      expect(invalid.body).toEqual([]);
      expect(await t.prisma.editorialEvent.count()).toBe(0);
    });

    it('confirms each upload once, only for its uploader or the admins', async () => {
      const admin = await createUser(t.app, t.prisma, {
        email: 'admin@example.test',
        role: 'ADMIN',
      });
      const otherEditor = await createUser(t.app, t.prisma, {
        email: 'editor2@example.test',
        role: 'CONTENT_EDITOR',
      });
      const requested = await as(editor)
        .post('/bo/media/uploads')
        .send({ kind: 'IMAGE', mimeType: 'image/png', sizeBytes: PNG.length })
        .expect(201);
      const { asset, upload: target } = requested.body;

      const early = await as(editor).post(`/bo/media/${asset.id}/complete`).expect(409);
      expect(early.body.code).toBe('CONFLICT');
      await as(otherEditor).post(`/bo/media/${asset.id}/complete`).expect(404);
      await as(editor).post('/bo/media/no-es-un-uuid/complete').expect(404);

      await http().put(target.url).set('Content-Type', 'image/png').send(PNG).expect(204);
      const ready = await as(admin).post(`/bo/media/${asset.id}/complete`).expect(200);
      expect(ready.body).toMatchObject({ status: 'READY', kind: 'IMAGE' });
      const again = await as(editor).post(`/bo/media/${asset.id}/complete`).expect(200);
      expect(again.body).toEqual(ready.body);
      expect(await audits('media.uploaded')).toBe(1);

      // Una imatge no serveix de vídeo, però sí de miniatura (amb la previsualització signada).
      await as(editor)
        .post('/bo/catalog/exercises')
        .send(newExercise({ videoAssetId: asset.id }))
        .expect(400);
      const withThumbnail = await as(editor)
        .post('/bo/catalog/exercises')
        .send(newExercise({ thumbnailAssetId: asset.id }))
        .expect(201);
      expect(withThumbnail.body.preview).toEqual({
        videoUrl: null,
        videoMimeType: null,
        thumbnailUrl: expect.stringMatching(/^\/media\/.+sig=/),
        subtitles: [],
      });
    });
  });

  it('reports the storage in the readiness check', async () => {
    const res = await http().get('/health/ready').expect(200);
    expect(res.body.info).toMatchObject({ database: { status: 'up' }, storage: { status: 'up' } });
  });
});
