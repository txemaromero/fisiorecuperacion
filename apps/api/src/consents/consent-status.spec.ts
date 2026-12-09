import { describe, expect, it } from 'vitest';
import { computeConsentStatus, type LatestConsent } from './consent-status';

const at = new Date('2026-11-01T10:00:00Z');
const current = { INFORMED_CONSENT: '1.0', TERMS: '1.0', PRIVACY: '1.0', HEALTH_DATA: '1.0' };

const grantedAll: LatestConsent[] = [
  { type: 'INFORMED', granted: true, createdAt: at, documentId: 'i1', documentVersion: '1.0' },
  { type: 'TERMS', granted: true, createdAt: at, documentId: 't1', documentVersion: '1.0' },
  { type: 'PRIVACY', granted: true, createdAt: at, documentId: 'p1', documentVersion: '1.0' },
  { type: 'HEALTH_DATA', granted: true, createdAt: at, documentId: 'h1', documentVersion: '1.0' },
];

describe('computeConsentStatus', () => {
  it('reports every required consent as pending for a user without consents', () => {
    const { consents, pending } = computeConsentStatus([], current);
    expect(consents).toHaveLength(6);
    expect(pending).toEqual(['INFORMED', 'TERMS', 'PRIVACY', 'HEALTH_DATA']);
    expect(consents.find((c) => c.type === 'ANALYTICS')).toMatchObject({
      required: false,
      granted: false,
      version: null,
    });
  });

  it('has nothing pending when the current versions are accepted', () => {
    const { pending, consents } = computeConsentStatus(grantedAll, current);
    expect(pending).toEqual([]);
    expect(consents.find((c) => c.type === 'TERMS')).toMatchObject({
      granted: true,
      version: '1.0',
      outdated: false,
      updatedAt: at.toISOString(),
    });
  });

  it('asks again for a required consent when a new version is published', () => {
    const { pending, consents } = computeConsentStatus(grantedAll, { ...current, TERMS: '1.1' });
    expect(pending).toEqual(['TERMS']);
    expect(consents.find((c) => c.type === 'TERMS')?.outdated).toBe(true);
  });

  it('treats a revoked required consent as pending and ignores optional ones', () => {
    const latest: LatestConsent[] = [
      ...grantedAll.filter((c) => c.type !== 'HEALTH_DATA'),
      {
        type: 'HEALTH_DATA',
        granted: false,
        createdAt: at,
        documentId: 'h1',
        documentVersion: '1.0',
      },
      {
        type: 'MARKETING',
        granted: false,
        createdAt: at,
        documentId: 'p0',
        documentVersion: '0.9',
      },
    ];
    const { pending, consents } = computeConsentStatus(latest, current);
    expect(pending).toEqual(['HEALTH_DATA']);
    expect(consents.find((c) => c.type === 'MARKETING')).toMatchObject({
      granted: false,
      outdated: false,
    });
  });
});
