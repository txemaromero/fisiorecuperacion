import { parseArgs } from 'node:util';

/** Ordres de la CLI de l'API (ADR-078). */
export type CliCommand =
  | { name: 'help' }
  | { name: 'check' }
  | { name: 'admin:create'; email: string; fullName: string; locale?: string }
  | { name: 'content:export'; out: string }
  | {
      name: 'content:import';
      from: string;
      author: string;
      validator: string;
      dryRun: boolean;
      allowDemo: boolean;
    };

/** Ús incorrecte: es mostra el missatge i l'ajuda, i la CLI acaba amb el codi 2. */
export class UsageError extends Error {}

export const USAGE = `CLI de Fisiorecuperación (ADR-078). Al contenidor: node dist/cli/main.js <ordre> [opcions]

Ordres:
  check
      Què falta perquè la instal·lació pugui atendre pacients. Acaba amb el codi 1 si hi ha errors.

  admin:create --email <correu> --name <nom complet> [--locale ca|es|en]
      Crea el primer compte ADMIN (actiu, sense contrasenya) i li envia l'enllaç per triar-la.

  content:export --out <carpeta buida>
      Exporta el catàleg publicat amb els vídeos, els textos legals vigents, el qüestionari final
      actiu i les respostes ràpides compartides (ADR-079).

  content:import --from <carpeta> --author <correu> --validator <correu> [--dry-run] [--allow-demo]
      Importa un paquet: ho valida tot abans d'escriure, crea o actualitza (mai no esborra) i ho deixa
      publicat. --author: CONTENT_EDITOR o ADMIN que importa. --validator: el fisioterapeuta que ha
      signat el dosier de validació clínica. --dry-run: mostra què canviaria, sense escriure res.
      --allow-demo: accepta contingut amb la marca de demostració (només per provar).

  help
      Aquesta ajuda.`;

const required = (values: Record<string, unknown>, ...names: string[]): void => {
  const missing = names.filter((name) => typeof values[name] !== 'string' || values[name] === '');
  if (missing.length > 0) {
    throw new UsageError(`Falta ${missing.map((name) => `--${name}`).join(', ')}`);
  }
};

/** Llegeix l'ordre i les opcions (sense `node` ni el nom del fitxer). */
export function parseCommand(argv: readonly string[]): CliCommand {
  const [name, ...rest] = argv;
  const parse = (options: Record<string, { type: 'string' | 'boolean' }>) => {
    try {
      return parseArgs({ args: [...rest], options, strict: true, allowPositionals: false }).values;
    } catch (error) {
      throw new UsageError((error as Error).message);
    }
  };
  switch (name) {
    case undefined:
    case 'help':
    case '--help':
    case '-h':
      return { name: 'help' };
    case 'check':
      parse({});
      return { name: 'check' };
    case 'admin:create': {
      const values = parse({
        email: { type: 'string' },
        name: { type: 'string' },
        locale: { type: 'string' },
      });
      required(values, 'email', 'name');
      return {
        name,
        email: values['email'] as string,
        fullName: values['name'] as string,
        ...(typeof values['locale'] === 'string' && { locale: values['locale'] }),
      };
    }
    case 'content:export': {
      const values = parse({ out: { type: 'string' } });
      required(values, 'out');
      return { name, out: values['out'] as string };
    }
    case 'content:import': {
      const values = parse({
        from: { type: 'string' },
        author: { type: 'string' },
        validator: { type: 'string' },
        'dry-run': { type: 'boolean' },
        'allow-demo': { type: 'boolean' },
      });
      required(values, 'from', 'author', 'validator');
      return {
        name,
        from: values['from'] as string,
        author: values['author'] as string,
        validator: values['validator'] as string,
        dryRun: values['dry-run'] === true,
        allowDemo: values['allow-demo'] === true,
      };
    }
    default:
      throw new UsageError(`Ordre desconeguda: ${name}`);
  }
}
