import { Injectable } from '@nestjs/common';
import { type Locale, SUPPORTED_LOCALES } from '@e-rehab/shared';
import { AuditService } from '../audit/audit.service';
import { AuthService } from '../auth/auth.service';
import { Clock } from '../jobs/clock';
import { PrismaService } from '../prisma/prisma.service';

/** Una ordre de posada en marxa que no es pot fer (el missatge es mostra tal qual a la CLI). */
export class SetupError extends Error {}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Primer compte ADMIN d'una instal·lació nova (ADR-078). Sense ADMIN no es pot entrar al backoffice,
 * i l'API només deixa crear usuaris a un ADMIN. El compte neix actiu, sense contrasenya: rep el correu
 * de «restablir la contrasenya» i, en el primer accés, ha de donar d'alta el TOTP (ADR-018).
 */
@Injectable()
export class BootstrapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auth: AuthService,
    private readonly audit: AuditService,
    private readonly clock: Clock,
  ) {}

  async createAdmin(input: {
    email: string;
    fullName: string;
    locale?: string;
  }): Promise<{ id: string; email: string }> {
    const email = input.email.trim().toLowerCase();
    const fullName = input.fullName.trim();
    const locale = (input.locale ?? 'ca') as Locale;
    if (!EMAIL.test(email)) throw new SetupError(`El correu no és vàlid: ${input.email}`);
    if (fullName.length < 2 || fullName.length > 120) {
      throw new SetupError('El nom ha de tenir entre 2 i 120 caràcters');
    }
    if (!SUPPORTED_LOCALES.includes(locale)) {
      throw new SetupError(`Idioma no vàlid: ${input.locale} (ca, es o en)`);
    }
    if (await this.prisma.user.findUnique({ where: { email }, select: { id: true } })) {
      throw new SetupError(`Ja hi ha un compte amb el correu ${email}`);
    }

    const user = await this.prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          email,
          fullName,
          locale,
          role: 'ADMIN',
          status: 'ACTIVE',
          emailVerifiedAt: this.clock.now(),
        },
      });
      await this.audit.record(
        {
          action: 'user.admin_bootstrap',
          entity: 'user',
          entityId: created.id,
          subjectUserId: created.id,
          metadata: { via: 'cli' },
        },
        tx,
      );
      return created;
    });
    // L'enllaç per triar la contrasenya (el mateix que «He oblidat la contrasenya» del backoffice).
    await this.auth.forgotPassword(email);
    return { id: user.id, email };
  }
}
