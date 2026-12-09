import type { INestApplication } from '@nestjs/common';
import {
  CSRF_HEADER,
  CSRF_HEADER_VALUE,
  type ConsentDecision,
  type LegalDocumentType,
  type Role,
} from '@e-rehab/shared';
import request from 'supertest';
import { expect } from 'vitest';
import { REFRESH_COOKIE } from '../../src/auth/auth.types';
import { TokenService } from '../../src/auth/token.service';
import { PasswordService } from '../../src/crypto/password.service';
import type { LegalDocument, User, UserStatus } from '../../src/generated/prisma/client';
import { Mailer, MemoryMailer } from '../../src/mail/mailer';
import type { PrismaService } from '../../src/prisma/prisma.service';
import { MemoryPushSender, PushSender } from '../../src/push/push-sender';

export const PASSWORD = 'contrasenya-de-prova-1';

export type LegalDocs = Record<LegalDocumentType, LegalDocument>;

/** Publica una versió de cada text legal (per defecte, la 1.0 en català). */
export async function seedLegalDocuments(
  prisma: PrismaService,
  version = '1.0',
  publishedAt = new Date(Date.now() - 60_000),
): Promise<LegalDocs> {
  const types: LegalDocumentType[] = ['INFORMED_CONSENT', 'TERMS', 'PRIVACY', 'HEALTH_DATA'];
  const docs = await Promise.all(
    types.map((type) =>
      prisma.legalDocument.create({
        data: {
          type,
          version,
          locale: 'ca',
          title: `${type} ${version}`,
          body: `# ${type}\n\nResponsable: {{ENTITAT}} ({{EMAIL_DPD}}).`,
          publishedAt,
        },
      }),
    ),
  );
  return Object.fromEntries(docs.map((doc) => [doc.type, doc])) as LegalDocs;
}

/** Els quatre consentiments obligatoris acceptats, i els opcionals segons es demani. */
export function consentDecisions(
  docs: LegalDocs,
  optional: { ANALYTICS?: boolean; MARKETING?: boolean } = {},
): ConsentDecision[] {
  return [
    { type: 'INFORMED', granted: true, documentId: docs.INFORMED_CONSENT.id },
    { type: 'TERMS', granted: true, documentId: docs.TERMS.id },
    { type: 'PRIVACY', granted: true, documentId: docs.PRIVACY.id },
    { type: 'HEALTH_DATA', granted: true, documentId: docs.HEALTH_DATA.id },
    { type: 'ANALYTICS', granted: optional.ANALYTICS ?? false },
    { type: 'MARKETING', granted: optional.MARKETING ?? false },
  ];
}

export function adultBirthDate(): string {
  return `${new Date().getUTCFullYear() - 35}-03-14`;
}

export function minorBirthDate(): string {
  return `${new Date().getUTCFullYear() - 14}-06-01`;
}

export function mailbox(app: INestApplication): MemoryMailer {
  const mailer = app.get(Mailer);
  if (!(mailer instanceof MemoryMailer))
    throw new Error('Els tests necessiten MAIL_TRANSPORT=memory');
  return mailer;
}

export function pushOutbox(app: INestApplication): MemoryPushSender {
  const sender = app.get(PushSender);
  if (!(sender instanceof MemoryPushSender)) {
    throw new Error('Els tests necessiten PUSH_DRIVER=memory');
  }
  return sender;
}

/** Token de l'enllaç de l'últim correu enviat a `to` que conté `path`. */
export function tokenFromMail(app: INestApplication, to: string, path: string): string {
  const mail = mailbox(app)
    .to(to)
    .find((m) => m.text.includes(path));
  const match = mail?.text.match(new RegExp(`${path}\\?token=([A-Za-z0-9_-]+)`));
  expect(match, `correu a ${to} amb un enllaç a ${path}`).toBeTruthy();
  return match![1]!;
}

export interface UserSeed {
  email: string;
  role?: Role;
  status?: UserStatus;
  verified?: boolean;
  fullName?: string;
  birthDate?: string;
  password?: string;
  /**
   * Pacients: consentiment de dades de salut donat (per defecte, sí). Sense, les rutes de dades de salut
   * responen 403 (ADR-056).
   */
  healthConsent?: boolean;
}

/** Crea un usuari directament a la BD (més ràpid que passar pel registre). */
export async function createUser(
  app: INestApplication,
  prisma: PrismaService,
  seed: UserSeed,
): Promise<User> {
  const role = seed.role ?? 'PATIENT';
  return prisma.user.create({
    data: {
      email: seed.email,
      fullName: seed.fullName ?? seed.email.split('@')[0]!,
      role,
      status: seed.status ?? 'ACTIVE',
      emailVerifiedAt: seed.verified === false ? null : new Date(),
      passwordHash: await app.get(PasswordService).hash(seed.password ?? PASSWORD),
      ...(role === 'PATIENT' && {
        patientProfile: {
          create: { birthDate: new Date(`${seed.birthDate ?? adultBirthDate()}T00:00:00Z`) },
        },
        ...(seed.healthConsent !== false && {
          consents: { create: { type: 'HEALTH_DATA', granted: true } },
        }),
      }),
    },
  });
}

/** Valor de la cookie del refresh token d'una resposta (o undefined si no n'hi ha). */
export function refreshCookieOf(res: request.Response): string | undefined {
  const cookies = ([] as string[]).concat(res.headers['set-cookie'] ?? []);
  const cookie = cookies.find((c) => c.startsWith(`${REFRESH_COOKIE}=`));
  const value = cookie?.split(';')[0]?.slice(REFRESH_COOKIE.length + 1);
  return value || undefined;
}

export function refreshRequest(app: INestApplication, cookie: string): request.Test {
  return request(app.getHttpServer())
    .post('/auth/refresh')
    .set('Cookie', `${REFRESH_COOKIE}=${cookie}`)
    .set(CSRF_HEADER, CSRF_HEADER_VALUE);
}

/** Inicia sessió (pacient o tutor) i retorna l'access token i la cookie del refresh. */
export async function login(
  app: INestApplication,
  email: string,
  password = PASSWORD,
): Promise<{ accessToken: string; refreshCookie: string }> {
  const res = await request(app.getHttpServer())
    .post('/auth/login')
    .send({ email, password })
    .expect(200);
  expect(res.body.kind).toBe('session');
  return { accessToken: res.body.accessToken, refreshCookie: refreshCookieOf(res)! };
}

/** Access token d'un usuari sense passar pel login (el login i el TOTP es proven a part). */
export function tokenFor(app: INestApplication, user: Pick<User, 'id' | 'role'>): string {
  return app.get(TokenService).signAccess(user).token;
}
