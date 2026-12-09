import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  hasDemoContentNotice,
  IOS_UNSUPPORTED_VIDEO_TYPES,
  LEGAL_DOCUMENT_TYPES,
} from '@e-rehab/shared';
import type { Env } from '../config/env';
import { Clock } from '../jobs/clock';
import { PrismaService } from '../prisma/prisma.service';

export type CheckLevel = 'ok' | 'warning' | 'error';

export interface CheckItem {
  level: CheckLevel;
  message: string;
}

export interface CheckReport {
  /** Cert si no hi ha cap error (els avisos no impedeixen obrir). */
  ok: boolean;
  items: CheckItem[];
}

/** Domini dels comptes del seed de demostració (`pnpm db:seed`). */
const DEMO_DOMAIN = '@erehab.test';

/**
 * Què falta perquè una instal·lació pugui atendre pacients (ADR-078). Els errors bloquegen l'obertura
 * (sense textos legals no es pot registrar ningú; sense catàleg publicat no es poden fer plans); els
 * avisos són coses a revisar, com les dades de demostració.
 */
@Injectable()
export class InstallCheckService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService<Env, true>,
    private readonly clock: Clock,
  ) {}

  async check(): Promise<CheckReport> {
    const items: CheckItem[] = [];
    const add = (level: CheckLevel, message: string) => items.push({ level, message });
    const production = this.config.get('NODE_ENV', { infer: true }) === 'production';
    const active = { status: 'ACTIVE' as const };

    const admins = await this.prisma.user.count({ where: { ...active, role: 'ADMIN' } });
    const physios = await this.prisma.user.count({ where: { ...active, role: 'PHYSIO' } });
    const professionals = await this.prisma.user.count({
      where: { ...active, role: { in: ['ADMIN', 'PHYSIO', 'CONTENT_EDITOR'] } },
    });
    add(admins > 0 ? 'ok' : 'error', `Comptes ADMIN actius: ${admins} (admin:create)`);
    add(physios > 0 ? 'ok' : 'error', `Fisioterapeutes actius: ${physios}`);
    if (professionals < 2) {
      add(
        'warning',
        'Amb un sol professional no es pot publicar res nou al CMS: qui valida ha de ser una altra persona',
      );
    }

    const legal = await this.prisma.legalDocument.findMany({
      where: { locale: 'ca', publishedAt: { lte: this.clock.now() } },
      select: { type: true },
      distinct: ['type'],
    });
    const missing = LEGAL_DOCUMENT_TYPES.filter((type) => !legal.some((d) => d.type === type));
    add(
      missing.length === 0 ? 'ok' : 'error',
      missing.length === 0
        ? 'Textos legals vigents en català: tots 4'
        : `Falten textos legals (sense ells no es pot registrar ningú): ${missing.join(', ')}`,
    );

    const questionnaire = await this.prisma.questionnaire.count({
      where: { kind: 'FINAL', active: true },
    });
    add(
      questionnaire > 0 ? 'ok' : 'error',
      questionnaire > 0 ? 'Qüestionari final actiu' : 'No hi ha cap qüestionari final actiu',
    );

    const treatments = await this.prisma.treatment.count({
      where: { status: 'PUBLISHED', exercises: { some: { exercise: { status: 'PUBLISHED' } } } },
    });
    add(
      treatments > 0 ? 'ok' : 'error',
      `Tractaments publicats amb exercicis: ${treatments}${treatments > 0 ? '' : ' (content:import)'}`,
    );

    const mail = this.config.get('MAIL_TRANSPORT', { infer: true });
    add(
      production && mail !== 'smtp' ? 'error' : 'ok',
      `Correu: ${mail}${production && mail !== 'smtp' ? ' (a producció cal smtp)' : ''}`,
    );
    const push = this.config.get('PUSH_DRIVER', { infer: true });
    if (production && push !== 'fcm') add('warning', `Avisos push: ${push} (no n'arribarà cap)`);
    const storage = this.config.get('STORAGE_DRIVER', { infer: true });
    if (production && storage === 'local') {
      add('warning', 'Fitxers al disc del contenidor (STORAGE_DRIVER=local): a producció, S3');
    }

    const demoUsers = await this.prisma.user.count({ where: { email: { endsWith: DEMO_DOMAIN } } });
    if (demoUsers > 0) {
      add(
        'warning',
        `Hi ha ${demoUsers} compte(s) de demostració (${DEMO_DOMAIN}): el seed no és per a producció`,
      );
    }
    const demoContent = await this.demoContentCount();
    if (demoContent > 0) {
      add(
        'warning',
        `Hi ha ${demoContent} element(s) publicats amb la marca de demostració: cal validar-los (docs/VALIDACION-CLINICA.md)`,
      );
    }
    // ADR-083: WebM no es reprodueix als iPhone amb iOS anterior al 17.4 (la app ho diu, però no es veu).
    const webm = await this.prisma.exercise.count({
      where: {
        status: 'PUBLISHED',
        videoAsset: { is: { status: 'READY', mimeType: { in: [...IOS_UNSUPPORTED_VIDEO_TYPES] } } },
      },
    });
    if (webm > 0) {
      add(
        'warning',
        `Hi ha ${webm} exercici(s) publicats amb vídeo WebM: als iPhone amb iOS anterior al 17.4 no es veuen; puja'ls en MP4 (H.264)`,
      );
    }

    return { ok: !items.some((item) => item.level === 'error'), items };
  }

  private async demoContentCount(): Promise<number> {
    const [exercises, treatments] = await Promise.all([
      this.prisma.exercise.findMany({
        where: { status: 'PUBLISHED' },
        select: { description: true },
      }),
      this.prisma.treatment.findMany({
        where: { status: 'PUBLISHED' },
        select: { description: true },
      }),
    ]);
    return [...exercises, ...treatments].filter((row) =>
      hasDemoContentNotice(JSON.stringify(row.description)),
    ).length;
  }
}
