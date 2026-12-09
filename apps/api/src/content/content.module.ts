import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BootstrapService } from './bootstrap.service';
import { ContentTransferService } from './content-transfer.service';
import { InstallCheckService } from './install-check.service';

/**
 * Posada en marxa i contingut validat (ADR-078, ADR-079). Sense rutes HTTP: els serveis els fa servir
 * la CLI (`src/cli/main.ts`), dins del contenidor de l'API.
 */
@Module({
  imports: [AuthModule],
  providers: [ContentTransferService, BootstrapService, InstallCheckService],
  exports: [ContentTransferService, BootstrapService, InstallCheckService],
})
export class ContentModule {}
