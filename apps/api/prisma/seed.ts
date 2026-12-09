/**
 * Dades de demostració. Idempotent: es pot executar diverses vegades.
 *
 *   pnpm db:seed
 *
 * Fase 1: textos legals (docs/legal), usuaris de demostració, consentiments i assignacions.
 * Fase 2: catàleg de demostració (seed-catalog.ts) i el vídeo de marcador de posició.
 * Fase 3: qüestionari final i plans amb sessions, feedback i alertes (seed-plans.ts).
 * Fase 4: respostes ràpides i converses del xat (seed-chat.ts).
 * Fase 5: tele-consultes (seed-teleconsultations.ts) i la parella fisio3/pacient4 dels e2e.
 * Fase 6: la parella fisio4/pacient5 (pla diari a les 19:00) per a l'e2e sense connexió.
 * Fase 7: els enllaços de la pantalla Configuració (xarxes, botigues, suport).
 * Fase 8: valoracions clíniques, mode estudi, patrocinador d'exemple i admin2 per a l'e2e (seed-backoffice.ts).
 * Fase 9: admin3 i fisio5 (flux crític de l'e2e) i admin4 (accessibilitat).
 * Les contrasenyes són NOMÉS de desenvolupament (vegeu el README).
 */
import { PrismaPg } from '@prisma/adapter-pg';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { REQUIRED_CONSENTS } from '@e-rehab/shared';
import { validateEnv } from '../src/config/env';
import { DataCipher } from '../src/crypto/data-cipher.service';
import { PasswordService } from '../src/crypto/password.service';
import { createObjectStorage } from '../src/storage/create-storage';
import {
  type ConsentType,
  type LegalDocumentType,
  PrismaClient,
  type Role,
} from '../src/generated/prisma/client';
import { legalTexts } from './legal-texts';
import { seedBackoffice } from './seed-backoffice';
import { seedCatalog } from './seed-catalog';
import { seedChat } from './seed-chat';
import { seedTeleconsultations } from './seed-teleconsultations';
import { seedPlans } from './seed-plans';

export const SEED_PASSWORD = 'erehab-dev-2026';

const repoRoot = resolve(__dirname, '../../..');
const rootEnv = join(repoRoot, '.env');
if (!process.env['DATABASE_URL'] && existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env['DATABASE_URL'] }),
});
const passwords = new PasswordService();

/**
 * Textos legals de `docs/legal/<idioma>/` (`legal-texts.ts`): el català i les traduccions al
 * castellà i a l'anglès. Els consentiments del seed es donen sobre els textos en català.
 */
async function seedLegal(): Promise<Record<LegalDocumentType, string>> {
  const ids = {} as Record<LegalDocumentType, string>;
  for (const { locale, text } of legalTexts(repoRoot)) {
    const row = await prisma.legalDocument.upsert({
      where: { type_version_locale: { type: text.type, version: text.version, locale } },
      update: {},
      create: { ...text, locale },
    });
    if (locale === 'ca') ids[text.type] = row.id;
  }
  return ids;
}

interface SeedUser {
  email: string;
  fullName: string;
  role: Role;
  birthDate?: string;
  collegiateNumber?: string;
  specialty?: string;
}

async function upsertUser(user: SeedUser, passwordHash: string) {
  return prisma.user.upsert({
    where: { email: user.email },
    update: {},
    create: {
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      status: 'ACTIVE',
      emailVerifiedAt: new Date(),
      passwordHash,
      ...(user.birthDate && {
        patientProfile: { create: { birthDate: new Date(`${user.birthDate}T00:00:00Z`) } },
      }),
      ...(user.collegiateNumber && {
        professionalProfile: {
          create: { collegiateNumber: user.collegiateNumber, specialty: user.specialty },
        },
      }),
    },
  });
}

const CONSENT_DOC: Record<ConsentType, LegalDocumentType> = {
  INFORMED: 'INFORMED_CONSENT',
  TERMS: 'TERMS',
  PRIVACY: 'PRIVACY',
  HEALTH_DATA: 'HEALTH_DATA',
  ANALYTICS: 'PRIVACY',
  MARKETING: 'PRIVACY',
};

async function seedConsents(
  userId: string,
  grantedById: string,
  docs: Record<LegalDocumentType, string>,
) {
  if (await prisma.consent.count({ where: { userId } })) return;
  await prisma.consent.createMany({
    data: [...REQUIRED_CONSENTS, 'ANALYTICS' as const, 'MARKETING' as const].map((type) => ({
      userId,
      grantedById,
      type,
      granted: REQUIRED_CONSENTS.includes(type),
      documentId: docs[CONSENT_DOC[type]],
      deviceId: 'seed',
    })),
  });
}

async function assign(patientId: string, physioId: string) {
  const active = await prisma.physioAssignment.findFirst({ where: { patientId, endedAt: null } });
  if (!active) await prisma.physioAssignment.create({ data: { patientId, physioId } });
}

async function main(): Promise<void> {
  const docs = await seedLegal();
  const passwordHash = await passwords.hash(SEED_PASSWORD);
  const year = new Date().getUTCFullYear();

  const admin = await upsertUser(
    { email: 'admin@erehab.test', fullName: 'Administración Fisiorecuperación', role: 'ADMIN' },
    passwordHash,
  );
  // Segona administració: la fa servir l'e2e del backoffice (admin@ dona d'alta el TOTP a l'spec del xat).
  await upsertUser(
    { email: 'admin2@erehab.test', fullName: 'Gestión Fisiorecuperación', role: 'ADMIN' },
    passwordHash,
  );
  // Fase 9: admin3 assigna el fisioterapeuta a l'e2e del flux crític i admin4 revisa l'accessibilitat.
  await upsertUser(
    { email: 'admin3@erehab.test', fullName: 'Coordinación Fisiorecuperación', role: 'ADMIN' },
    passwordHash,
  );
  await upsertUser(
    { email: 'admin4@erehab.test', fullName: 'Calidad Fisiorecuperación', role: 'ADMIN' },
    passwordHash,
  );
  const fisio1 = await upsertUser(
    {
      email: 'fisio1@erehab.test',
      fullName: 'Marta Riera',
      role: 'PHYSIO',
      collegiateNumber: 'DEMO-0001',
      specialty: 'Fisioterapia musculoesquelética',
    },
    passwordHash,
  );
  const fisio2 = await upsertUser(
    {
      email: 'fisio2@erehab.test',
      fullName: 'Jordi Pons',
      role: 'PHYSIO',
      collegiateNumber: 'DEMO-0002',
      specialty: 'Fisioterapia deportiva',
    },
    passwordHash,
  );
  const editor = await upsertUser(
    {
      email: 'editor@erehab.test',
      fullName: 'Núria Camps',
      role: 'CONTENT_EDITOR',
      collegiateNumber: 'DEMO-0003',
      specialty: 'Fisioterapia',
    },
    passwordHash,
  );

  const anna = await upsertUser(
    {
      email: 'pacient1@erehab.test',
      fullName: 'Anna Puig',
      role: 'PATIENT',
      birthDate: `${year - 42}-03-14`,
    },
    passwordHash,
  );
  const pau = await upsertUser(
    {
      email: 'pacient2@erehab.test',
      fullName: 'Pau Vila',
      role: 'PATIENT',
      birthDate: `${year - 35}-09-02`,
    },
    passwordHash,
  );
  const tutor = await upsertUser(
    { email: 'tutor@erehab.test', fullName: 'Laura Soler', role: 'GUARDIAN' },
    passwordHash,
  );
  const nil = await upsertUser(
    {
      email: 'pacient3@erehab.test',
      fullName: 'Nil Soler',
      role: 'PATIENT',
      birthDate: `${year - 14}-06-01`,
    },
    passwordHash,
  );
  await prisma.patientProfile.update({
    where: { userId: nil.id },
    data: { guardianUserId: tutor.id },
  });

  // Parella per als e2e de la tele-consulta (cada professional dona d'alta el TOTP en un sol spec).
  const fisio3 = await upsertUser(
    {
      email: 'fisio3@erehab.test',
      fullName: 'Laia Ferrer',
      role: 'PHYSIO',
      collegiateNumber: 'DEMO-0004',
      specialty: 'Fisioterapia neuromusculoesquelética',
    },
    passwordHash,
  );
  const joan = await upsertUser(
    {
      email: 'pacient4@erehab.test',
      fullName: 'Joan Mas',
      role: 'PATIENT',
      birthDate: `${year - 51}-01-20`,
    },
    passwordHash,
  );

  // Parella per a l'e2e sense connexió (Fase 6).
  const fisio4 = await upsertUser(
    {
      email: 'fisio4@erehab.test',
      fullName: 'Pere Camps',
      role: 'PHYSIO',
      collegiateNumber: 'DEMO-0005',
      specialty: 'Fisioterapia musculoesquelética',
    },
    passwordHash,
  );
  // Fisioterapeuta del flux crític de l'e2e (Fase 9): comença sense pacients.
  await upsertUser(
    {
      email: 'fisio5@erehab.test',
      fullName: 'Sergi Roca',
      role: 'PHYSIO',
      collegiateNumber: 'DEMO-0006',
      specialty: 'Fisioterapia musculoesquelética',
    },
    passwordHash,
  );
  const clara = await upsertUser(
    {
      email: 'pacient5@erehab.test',
      fullName: 'Clara Vidal',
      role: 'PATIENT',
      birthDate: `${year - 38}-05-09`,
    },
    passwordHash,
  );

  await seedConsents(anna.id, anna.id, docs);
  await seedConsents(clara.id, clara.id, docs);
  await seedConsents(joan.id, joan.id, docs);
  await seedConsents(pau.id, pau.id, docs);
  await seedConsents(nil.id, tutor.id, docs);
  await seedConsents(tutor.id, tutor.id, docs);

  await assign(anna.id, fisio1.id);
  await assign(pau.id, fisio1.id);
  await assign(nil.id, fisio2.id);
  await assign(joan.id, fisio3.id);
  await assign(clara.id, fisio4.id);

  // El mateix emmagatzematge que la API (STORAGE_DRIVER de l'entorn).
  const env = validateEnv(process.env);
  const storage = createObjectStorage((key) => env[key]);
  await storage.ensureReady();
  const catalog = await seedCatalog(prisma, storage, {
    authorId: editor.id,
    validatorId: fisio1.id,
  });
  const plans = await seedPlans(prisma, {
    anna: anna.id,
    pau: pau.id,
    nil: nil.id,
    clara: clara.id,
    fisio1: fisio1.id,
    fisio2: fisio2.id,
    fisio4: fisio4.id,
  });
  const cipher = new DataCipher({
    get: (key: 'DATA_ENCRYPTION_KEY') => env[key],
  } as unknown as ConstructorParameters<typeof DataCipher>[0]);
  const teleconsultations = await seedTeleconsultations(prisma, cipher, {
    anna: anna.id,
    pau: pau.id,
    fisio1: fisio1.id,
  });
  // Enllaços de la pantalla Configuració (RF-13, ADR-057): adreces d'exemple, no comptes reals.
  const links = {
    social: [
      { network: 'Instagram', url: 'https://example.org/fisiorecuperacion/instagram' },
      { network: 'YouTube', url: 'https://example.org/fisiorecuperacion/youtube' },
      { network: 'LinkedIn', url: 'https://example.org/fisiorecuperacion/linkedin' },
    ],
    appStore: 'https://example.org/fisiorecuperacion/app-store',
    googlePlay: 'https://example.org/fisiorecuperacion/google-play',
    supportEmail: 'soporte@example.test',
    website: 'https://example.org/fisiorecuperacion',
  };
  await prisma.appSetting.upsert({
    where: { key: 'app.links' },
    update: { value: links },
    create: { key: 'app.links', value: links },
  });

  const chat = await seedChat(prisma, cipher, {
    anna: anna.id,
    nil: nil.id,
    fisio1: fisio1.id,
    fisio2: fisio2.id,
  });
  const backoffice = await seedBackoffice(prisma, storage, cipher, {
    anna: anna.id,
    pau: pau.id,
    fisio1: fisio1.id,
    admin: admin.id,
  });

  console.warn(
    `Seed fet: ${await prisma.user.count()} usuaris (admin: ${admin.email}), ` +
      `${await prisma.legalDocument.count()} textos legals, ${catalog.treatments} tractaments i ` +
      `${catalog.exercises} exercicis i ${plans.plans} plans (${plans.sessions} sessions), ${chat.messages} missatges, ${teleconsultations} tele-consultes i ${backoffice.assessments} valoracions clíniques de demostració. Contrasenya de desenvolupament: ${SEED_PASSWORD}`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
