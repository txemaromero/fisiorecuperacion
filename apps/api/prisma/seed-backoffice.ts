/**
 * Backoffice complet (Fase 8): valoracions clíniques de demostració (Anna: inicial i de seguiment; Pau:
 * inicial i final), el mode estudi desactivat amb una llavor d'exemple i un patrocinador d'exemple ocult
 * amb un logotip generat aquí (no és el de cap entitat real). Dates relatives al dia del seed.
 */
import { deflateSync, crc32 } from 'node:zlib';
import { type AssessmentData, DEMO_CONTENT_NOTICE, emptyAssessment } from '@e-rehab/shared';
import type { DataCipher } from '../src/crypto/data-cipher.service';
import type { AssessmentKind, PrismaClient } from '../src/generated/prisma/client';
import { addLocalDays, localDateOf, toDateColumn } from '../src/plans/local-time';
import type { ObjectStorage } from '../src/storage/object-storage';
import { seedId } from './seed-catalog';

const SPONSOR_LOGO_KEY = 'branding/demo-sponsor.png';

/** PNG d'un sol color (RGB), sense dependències: per al logotip de mostra. */
function solidPng(width: number, height: number, [r, g, b]: [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, crc]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8); // 8 bits, RGB
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3)]);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

interface AssessmentSeed {
  key: string;
  patientId: string;
  kind: AssessmentKind;
  day: number;
  data: AssessmentData;
  notes?: string;
}

const knee = (flexion: number, extension: number, quadriceps: number, hamstrings: number) => ({
  rangeOfMotion: [
    { joint: 'Rodilla', movement: 'Flexión', side: 'RIGHT' as const, degrees: flexion },
    { joint: 'Rodilla', movement: 'Extensión', side: 'RIGHT' as const, degrees: extension },
  ],
  muscleStrength: [
    { muscle: 'Cuádriceps', side: 'RIGHT' as const, grade: quadriceps },
    { muscle: 'Isquiotibiales', side: 'RIGHT' as const, grade: hamstrings },
  ],
});

export async function seedBackoffice(
  prisma: PrismaClient,
  storage: ObjectStorage,
  cipher: DataCipher,
  users: { anna: string; pau: string; fisio1: string; admin: string },
  now = new Date(),
): Promise<{ assessments: number }> {
  const today = localDateOf(now);
  const assessments: AssessmentSeed[] = [
    {
      key: 'anna-initial',
      patientId: users.anna,
      kind: 'INITIAL',
      day: -20,
      data: {
        ...emptyAssessment(),
        ...knee(85, 10, 3, 3),
        pain: 7,
        dailyLifeImpact: 7,
        specificScale: { name: 'KOOS (dolor)', score: 45, max: 100, higherIsBetter: true },
        adherence: { exercisesPerWeek: null, doubts: 6 },
        saturation: { inPersonNeed: 7, externalInfo: 6 },
      },
      notes: `${DEMO_CONTENT_NOTICE.es}.`,
    },
    {
      key: 'anna-follow-up',
      patientId: users.anna,
      kind: 'FOLLOW_UP',
      day: -3,
      data: {
        ...emptyAssessment(),
        ...knee(105, 5, 4, 3),
        pain: 4,
        dailyLifeImpact: 5,
        specificScale: { name: 'KOOS (dolor)', score: 62, max: 100, higherIsBetter: true },
        adherence: { exercisesPerWeek: 5, doubts: 4 },
        saturation: { inPersonNeed: 4, externalInfo: 3 },
      },
    },
    {
      key: 'pau-initial',
      patientId: users.pau,
      kind: 'INITIAL',
      day: -40,
      data: {
        ...emptyAssessment(),
        ...knee(95, 5, 3, 4),
        pain: 6,
        dailyLifeImpact: 6,
        specificScale: { name: 'Lysholm', score: 58, max: 100, higherIsBetter: true },
        adherence: { exercisesPerWeek: null, doubts: 5 },
        saturation: { inPersonNeed: 6, externalInfo: 5 },
      },
    },
    {
      key: 'pau-final',
      patientId: users.pau,
      kind: 'FINAL',
      day: -2,
      data: {
        ...emptyAssessment(),
        ...knee(125, 0, 5, 4),
        pain: 2,
        dailyLifeImpact: 2,
        specificScale: { name: 'Lysholm', score: 86, max: 100, higherIsBetter: true },
        adherence: { exercisesPerWeek: 5, doubts: 2 },
        saturation: { inPersonNeed: 2, externalInfo: 2 },
        satisfaction: 9,
        perceivedImprovement: 8,
      },
      notes: `${DEMO_CONTENT_NOTICE.es}.`,
    },
  ];
  for (const assessment of assessments) {
    const id = seedId(`assessment:${assessment.key}`);
    const data = {
      patientId: assessment.patientId,
      physioId: users.fisio1,
      kind: assessment.kind,
      assessedOn: toDateColumn(addLocalDays(today, assessment.day)),
      data: assessment.data as object,
      notesEnc: assessment.notes ? cipher.encrypt(assessment.notes) : null,
    };
    await prisma.clinicalAssessment.upsert({
      where: { id },
      update: data,
      create: { id, ...data },
    });
  }

  // Mode estudi (ADR-065): desactivat, amb una llavor d'exemple.
  await prisma.appSetting.upsert({
    where: { key: 'study' },
    update: {},
    create: {
      key: 'study',
      value: { enabled: false, seed: 'e-rehab-estudi-demo', followUpDays: 90 },
      updatedById: users.admin,
    },
  });

  // Patrocinador d'exemple, ocult: l'administració el pot fer visible des dels Ajustos (ADR-062).
  const logo = solidPng(160, 48, [0x1f, 0x6f, 0xb2]);
  if ((await storage.size(SPONSOR_LOGO_KEY)) === null) {
    await storage.put(SPONSOR_LOGO_KEY, logo, 'image/png');
  }
  const asset = await prisma.mediaAsset.upsert({
    where: { key: SPONSOR_LOGO_KEY },
    update: { status: 'READY' },
    create: {
      id: seedId('media:demo-sponsor'),
      key: SPONSOR_LOGO_KEY,
      kind: 'IMAGE',
      mimeType: 'image/png',
      sizeBytes: logo.length,
      status: 'READY',
      scope: 'BRANDING',
      uploadedById: users.admin,
    },
  });
  await prisma.appSetting.upsert({
    where: { key: 'app.sponsors' },
    update: {},
    create: {
      key: 'app.sponsors',
      value: [
        {
          id: 'demo',
          name: 'Entidad colaboradora (ejemplo)',
          url: 'https://example.org',
          logoAssetId: asset.id,
          visible: false,
        },
      ],
      updatedById: users.admin,
    },
  });
  return { assessments: assessments.length };
}
