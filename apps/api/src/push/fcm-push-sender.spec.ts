import { createVerify, generateKeyPairSync } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { FcmPushSender, parseServiceAccount } from './fcm-push-sender';
import type { PushDelivery } from './push-sender';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const account = {
  client_email: 'push@e-rehab-demo.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
};

const delivery: PushDelivery = {
  userId: 'u1',
  targets: [
    { platform: 'ANDROID', token: 'token-ok' },
    { platform: 'IOS', token: 'token-gone' },
  ],
  message: { title: 'Fisiorecuperación', body: 'Tens un missatge nou', route: '/tabs/xat' },
};

function fakeFetch() {
  return vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const target = String(url);
    if (target === 'https://oauth2.googleapis.com/token') {
      return Response.json({ access_token: 'oauth-token', expires_in: 3600 });
    }
    const body = JSON.parse(String(init?.body)) as { message: { token: string } };
    if (body.message.token === 'token-gone') {
      return Response.json(
        {
          error: {
            status: 'NOT_FOUND',
            details: [
              {
                '@type': 'type.googleapis.com/google.firebase.fcm.v1.FcmError',
                errorCode: 'UNREGISTERED',
              },
            ],
          },
        },
        { status: 404 },
      );
    }
    return Response.json({ name: 'projects/e-rehab-demo/messages/1' });
  });
}

describe('FcmPushSender (ADR-072)', () => {
  it('signs a service-account JWT, sends to each device and reports invalid tokens', async () => {
    const fetchFn = fakeFetch();
    const sender = new FcmPushSender(account, 'e-rehab-demo', fetchFn as typeof fetch);

    const result = await sender.send(delivery);
    expect(result).toEqual({ invalidTokens: ['token-gone'] });

    const [oauthUrl, oauthInit] = fetchFn.mock.calls[0]!;
    expect(oauthUrl).toBe('https://oauth2.googleapis.com/token');
    const form = new URLSearchParams(String(oauthInit?.body));
    expect(form.get('grant_type')).toBe('urn:ietf:params:oauth:grant-type:jwt-bearer');
    const [header, claims, signature] = form.get('assertion')!.split('.');
    expect(
      createVerify('RSA-SHA256')
        .update(`${header}.${claims}`)
        .verify(publicKey, signature!, 'base64url'),
    ).toBe(true);
    expect(JSON.parse(Buffer.from(claims!, 'base64url').toString())).toMatchObject({
      iss: account.client_email,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
    });

    const sends = fetchFn.mock.calls.slice(1);
    expect(sends).toHaveLength(2);
    const [url, init] = sends[0]!;
    expect(url).toBe('https://fcm.googleapis.com/v1/projects/e-rehab-demo/messages:send');
    expect((init?.headers as Record<string, string>)['Authorization']).toBe('Bearer oauth-token');
    // Sense dades de salut: títol, text i la ruta de l'app.
    expect(JSON.parse(String(init?.body))).toEqual({
      message: {
        token: 'token-ok',
        notification: { title: 'Fisiorecuperación', body: 'Tens un missatge nou' },
        data: { route: '/tabs/xat' },
        android: { priority: 'high' },
        apns: { payload: { aps: { sound: 'default' } } },
      },
    });
  });

  it('reuses the access token while it is valid', async () => {
    const fetchFn = fakeFetch();
    const sender = new FcmPushSender(account, 'e-rehab-demo', fetchFn as typeof fetch);
    await sender.send(delivery);
    await sender.send(delivery);
    const oauthCalls = fetchFn.mock.calls.filter(
      ([url]) => String(url) === 'https://oauth2.googleapis.com/token',
    );
    expect(oauthCalls).toHaveLength(1);
  });

  it('reads the base64 service account and rejects an incomplete one', () => {
    const encoded = Buffer.from(JSON.stringify({ ...account, project_id: 'x' })).toString('base64');
    expect(parseServiceAccount(encoded).client_email).toBe(account.client_email);
    expect(() =>
      parseServiceAccount(Buffer.from('{"client_email":"x"}').toString('base64')),
    ).toThrow();
  });
});
