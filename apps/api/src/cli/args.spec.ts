import { describe, expect, it } from 'vitest';
import { parseCommand, UsageError } from './args';

describe('CLI arguments (ADR-078)', () => {
  it('reads each command with its options', () => {
    expect(parseCommand([])).toEqual({ name: 'help' });
    expect(parseCommand(['--help'])).toEqual({ name: 'help' });
    expect(parseCommand(['check'])).toEqual({ name: 'check' });
    expect(parseCommand(['admin:create', '--email', 'a@b.cat', '--name', 'Anna'])).toEqual({
      name: 'admin:create',
      email: 'a@b.cat',
      fullName: 'Anna',
    });
    expect(
      parseCommand(['admin:create', '--email', 'a@b.cat', '--name', 'Anna', '--locale', 'es']),
    ).toMatchObject({ locale: 'es' });
    expect(parseCommand(['content:export', '--out', '/tmp/paquet'])).toEqual({
      name: 'content:export',
      out: '/tmp/paquet',
    });
    expect(
      parseCommand([
        'content:import',
        '--from',
        '/tmp/paquet',
        '--author',
        'editora@b.cat',
        '--validator',
        'fisio@b.cat',
        '--dry-run',
      ]),
    ).toEqual({
      name: 'content:import',
      from: '/tmp/paquet',
      author: 'editora@b.cat',
      validator: 'fisio@b.cat',
      dryRun: true,
      allowDemo: false,
    });
  });

  it('refuses unknown commands, unknown options and missing values', () => {
    expect(() => parseCommand(['deploy'])).toThrow(new UsageError('Ordre desconeguda: deploy'));
    expect(() => parseCommand(['check', '--force'])).toThrow(UsageError);
    expect(() => parseCommand(['content:export'])).toThrow('Falta --out');
    expect(() => parseCommand(['content:import', '--from', 'x'])).toThrow(
      'Falta --author, --validator',
    );
    expect(() => parseCommand(['admin:create', '--email', 'a@b.cat', '--name', ''])).toThrow(
      'Falta --name',
    );
  });
});
