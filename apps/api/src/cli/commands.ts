import { resolve } from 'node:path';
import type { INestApplicationContext } from '@nestjs/common';
import { BootstrapService, SetupError } from '../content/bootstrap.service';
import {
  type Changes,
  ContentPackageError,
  ContentTransferService,
  type ImportReport,
} from '../content/content-transfer.service';
import { InstallCheckService } from '../content/install-check.service';
import type { CliCommand } from './args';
import { USAGE } from './args';

type Write = (line: string) => void;

const changes = (label: string, c: Changes) =>
  `${label}: ${c.created} nous, ${c.updated} actualitzats, ${c.unchanged} iguals`;

export function formatImport(report: ImportReport): string[] {
  const questionnaire = {
    published: 'es publica',
    skipped: "ja n'hi havia un (les versions noves, al backoffice)",
    absent: 'el paquet no en porta cap',
  }[report.questionnaire];
  return [
    `Paquet exportat el ${report.exportedAt}`,
    changes('Zones', report.zones),
    changes('Exercicis', report.exercises),
    changes('Tractaments', report.treatments),
    `Fitxers: ${report.media.uploaded} per pujar, ${report.media.reused} ja hi són`,
    `Textos legals: ${report.legal.published.length > 0 ? `es publiquen ${report.legal.published.join(', ')}` : 'cap de nou'}${
      report.legal.skipped.length > 0
        ? `; ja n'hi havia de ${report.legal.skipped.join(', ')} (les versions noves, al backoffice)`
        : ''
    }`,
    `Qüestionari final: ${questionnaire}`,
    changes('Respostes ràpides compartides', report.quickReplies),
    report.dryRun
      ? "Simulació (--dry-run): no s'ha escrit res. Torna-ho a executar sense --dry-run per importar."
      : 'Importació feta: el contingut és publicat, amb el validador indicat.',
  ];
}

/**
 * Executa una ordre amb els serveis de l'API ja arrencats. Retorna el codi de sortida: 0 si ha anat bé,
 * 1 si l'ordre no s'ha pogut fer (paquet no vàlid, compte que ja existeix, instal·lació incompleta).
 */
export async function runCommand(
  command: CliCommand,
  app: INestApplicationContext,
  write: Write,
): Promise<number> {
  try {
    switch (command.name) {
      case 'help':
        write(USAGE);
        return 0;
      case 'check': {
        const report = await app.get(InstallCheckService).check();
        const mark = { ok: '✔', warning: '!', error: '✖' } as const;
        for (const item of report.items) write(`${mark[item.level]} ${item.message}`);
        write(report.ok ? 'La instal·lació pot obrir.' : 'Encara no pot obrir: corregeix els ✖.');
        return report.ok ? 0 : 1;
      }
      case 'admin:create': {
        const admin = await app.get(BootstrapService).createAdmin(command);
        write(`Compte ADMIN creat: ${admin.email}`);
        write(
          "S'hi ha enviat l'enllaç per triar la contrasenya (caduca en una hora; si caduca, «He oblidat la contrasenya» al backoffice). En el primer accés caldrà donar d'alta el TOTP.",
        );
        return 0;
      }
      case 'content:export': {
        const dir = resolve(command.out);
        const report = await app.get(ContentTransferService).exportTo(dir);
        write(`Paquet exportat a ${dir}`);
        write(
          `Zones: ${report.zones} · exercicis: ${report.exercises} · tractaments: ${report.treatments} · fitxers: ${report.media}`,
        );
        write(
          `Textos legals: ${report.legal} · qüestionari final: ${report.questionnaire ? 'sí' : 'no'} · respostes ràpides: ${report.quickReplies}`,
        );
        for (const warning of report.warnings) write(`! ${warning}`);
        return 0;
      }
      case 'content:import': {
        const report = await app.get(ContentTransferService).importFrom(resolve(command.from), {
          author: command.author,
          validator: command.validator,
          dryRun: command.dryRun,
          allowDemo: command.allowDemo,
        });
        for (const line of formatImport(report)) write(line);
        return 0;
      }
    }
  } catch (error) {
    if (error instanceof ContentPackageError || error instanceof SetupError) {
      write(error.message);
      return 1;
    }
    throw error;
  }
}
