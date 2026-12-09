import { describe, expect, it } from 'vitest';
import { isAnonymousScreen } from './analytics.js';

describe('analytics screens', () => {
  it('accepts route templates', () => {
    for (const screen of [
      '/',
      '/tabs/exercicis',
      '/sessio/:id',
      '/configuracio/ajuda',
      '/menors/:id',
    ]) {
      expect(isAnonymousScreen(screen), screen).toBe(true);
    }
  });

  it('refuses anything that could identify someone', () => {
    for (const screen of [
      '/sessio/0190a1b2-c3d4-7e5f-8a9b-0c1d2e3f4a5b',
      '/plans/12345',
      '/perfil?email=anna@example.test',
      'tabs/xat',
      '/Tabs',
      `/${'a'.repeat(90)}`,
      '/sessio//valoracio',
    ]) {
      expect(isAnonymousScreen(screen), screen).toBe(false);
    }
  });
});
