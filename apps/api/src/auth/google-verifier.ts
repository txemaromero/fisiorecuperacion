import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import type { Env } from '../config/env';

/** Identitat extreta d'un ID token de Google ja verificat. */
export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

/**
 * Verificació dels ID tokens de Google al backend (ADR-022). Adaptador abstracte perquè els tests
 * el puguin substituir sense xarxa.
 */
export abstract class GoogleVerifier {
  abstract readonly enabled: boolean;
  /** Retorna la identitat, o null si el token no és vàlid (signatura, audiència, caducitat). */
  abstract verify(idToken: string): Promise<GoogleIdentity | null>;
}

@Injectable()
export class GoogleAuthLibraryVerifier extends GoogleVerifier {
  private readonly logger = new Logger(GoogleVerifier.name);
  private readonly audiences: string[];
  private readonly client = new OAuth2Client();

  constructor(config: ConfigService<Env, true>) {
    super();
    this.audiences = config.get('GOOGLE_CLIENT_IDS', { infer: true });
  }

  get enabled(): boolean {
    return this.audiences.length > 0;
  }

  async verify(idToken: string): Promise<GoogleIdentity | null> {
    try {
      const ticket = await this.client.verifyIdToken({ idToken, audience: this.audiences });
      const payload = ticket.getPayload();
      if (!payload?.sub || !payload.email) return null;
      return {
        sub: payload.sub,
        email: payload.email,
        emailVerified: payload.email_verified === true,
        name: payload.name ?? payload.email.split('@')[0] ?? payload.email,
      };
    } catch (error) {
      this.logger.warn(`ID token de Google rebutjat: ${(error as Error).message}`);
      return null;
    }
  }
}
