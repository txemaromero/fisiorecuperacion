import { createSign } from 'node:crypto';
import { Logger } from '@nestjs/common';
import { type PushDelivery, type PushResult, PushSender } from './push-sender';

/** Camps del JSON de la compte de servei de Firebase que fan falta (la resta s'ignora). */
export interface FcmServiceAccount {
  project_id?: string;
  client_email: string;
  private_key: string;
  token_uri?: string;
}

const GOOGLE_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
/** Es renova el token d'accés un minut abans que caduqui. */
const TOKEN_MARGIN_MS = 60_000;

const base64url = (value: string): string => Buffer.from(value).toString('base64url');

/** Llegeix `FCM_SERVICE_ACCOUNT` (el JSON de la compte de servei en base64). */
export function parseServiceAccount(base64: string): FcmServiceAccount {
  const account = JSON.parse(Buffer.from(base64, 'base64').toString('utf8')) as FcmServiceAccount;
  if (!account.client_email || !account.private_key) {
    throw new Error('La compte de servei no té client_email o private_key');
  }
  return account;
}

/**
 * Enviament real per Firebase Cloud Messaging, API HTTP v1 (ADR-072). Cobreix Android i iOS: a
 * Firebase s'hi puja la clau APNs d'Apple. L'autenticació és un JWT de la compte de servei signat
 * amb RS256 (`node:crypto`) que es bescanvia per un token d'accés d'una hora.
 *
 * Els avisos no porten dades de salut (ADR-049): títol, text i la ruta de l'app que s'obre.
 * Els tokens que FCM dona per invàlids (app desinstal·lada, token caducat) es retornen perquè
 * `PushService` els esborri.
 */
export class FcmPushSender extends PushSender {
  private readonly logger = new Logger('FcmPush');
  private accessToken: { value: string; expiresAt: number } | null = null;

  constructor(
    private readonly account: FcmServiceAccount,
    private readonly projectId: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    super();
  }

  async send({ targets, message }: PushDelivery): Promise<PushResult> {
    if (targets.length === 0) return { invalidTokens: [] };
    const token = await this.token();
    const invalidTokens: string[] = [];
    await Promise.all(
      targets.map(async (target) => {
        const res = await this.fetchFn(
          `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`,
          {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
            body: JSON.stringify({
              message: {
                token: target.token,
                notification: { title: message.title, body: message.body },
                data: { route: message.route },
                android: { priority: 'high' },
                apns: { payload: { aps: { sound: 'default' } } },
              },
            }),
          },
        );
        if (res.ok) return;
        const code = await errorCode(res);
        if (res.status === 404 || code === 'UNREGISTERED' || code === 'INVALID_ARGUMENT') {
          invalidTokens.push(target.token);
        } else {
          this.logger.warn(`FCM ha rebutjat un avís (${res.status} ${code ?? ''})`);
        }
      }),
    );
    return { invalidTokens };
  }

  /** Token d'accés d'OAuth 2.0 (es reaprofita mentre és vàlid). */
  private async token(): Promise<string> {
    if (this.accessToken && this.accessToken.expiresAt - TOKEN_MARGIN_MS > Date.now()) {
      return this.accessToken.value;
    }
    const audience = this.account.token_uri ?? GOOGLE_TOKEN_URI;
    const now = Math.floor(Date.now() / 1000);
    const unsigned = `${base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${base64url(
      JSON.stringify({
        iss: this.account.client_email,
        scope: FCM_SCOPE,
        aud: audience,
        iat: now,
        exp: now + 3600,
      }),
    )}`;
    const signature = createSign('RSA-SHA256')
      .update(unsigned)
      .sign(this.account.private_key, 'base64url');
    const res = await this.fetchFn(audience, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion: `${unsigned}.${signature}`,
      }).toString(),
    });
    if (!res.ok) throw new Error(`No s'ha pogut obtenir el token de FCM (${res.status})`);
    const body = (await res.json()) as { access_token: string; expires_in: number };
    this.accessToken = {
      value: body.access_token,
      expiresAt: Date.now() + body.expires_in * 1000,
    };
    return body.access_token;
  }
}

/** Codi d'error de FCM (`FcmError.errorCode` o l'estat de Google), si n'hi ha. */
async function errorCode(res: Response): Promise<string | null> {
  try {
    const body = (await res.json()) as {
      error?: { status?: string; details?: { '@type'?: string; errorCode?: string }[] };
    };
    const fcm = body.error?.details?.find((d) => d['@type']?.endsWith('FcmError'));
    return fcm?.errorCode ?? body.error?.status ?? null;
  } catch {
    return null;
  }
}
