/**
 * CLI de l'API (ADR-078): posada en marxa d'una instal·lació i contingut validat. Es compila amb
 * l'API, així que és a la imatge:
 *
 *   docker compose exec api node dist/cli/main.js check
 *   pnpm --filter @e-rehab/api cli check        # en local, després de `build`
 *
 * Arrenca els serveis de l'API sense servidor HTTP i sense tasques programades.
 */
import './cli-env';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../app.module';
import { parseCommand, USAGE, UsageError } from './args';
import { runCommand } from './commands';

async function main(argv: readonly string[]): Promise<number> {
  const write = (line: string) => process.stdout.write(`${line}\n`);
  let command;
  try {
    command = parseCommand(argv);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    process.stderr.write(`${error.message}\n\n${USAGE}\n`);
    return 2;
  }
  if (command.name === 'help') {
    write(USAGE);
    return 0;
  }

  const app = await NestFactory.createApplicationContext(AppModule, { logger: ['error', 'warn'] });
  try {
    return await runCommand(command, app, write);
  } finally {
    await app.close();
  }
}

main(process.argv.slice(2)).then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  },
);
