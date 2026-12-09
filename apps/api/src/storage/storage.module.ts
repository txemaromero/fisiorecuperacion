import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { createObjectStorage } from './create-storage';
import { MediaCleanupService } from './media-cleanup.service';
import { MediaController } from './media.controller';
import { MediaService } from './media.service';
import { ObjectStorage } from './object-storage';
import { StorageService } from './storage.service';
import { UploadLimitsService } from './upload-limits.service';

/**
 * Emmagatzematge d'objectes (ADR-027). L'adaptador depèn de `STORAGE_DRIVER`. Cada nit s'esborren els
 * fitxers que no fa servir res (`MediaCleanupService`, ADR-090).
 */
@Global()
@Module({
  controllers: [MediaController],
  providers: [
    {
      provide: ObjectStorage,
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>): ObjectStorage =>
        createObjectStorage((key) => config.get(key, { infer: true })),
    },
    StorageService,
    UploadLimitsService,
    MediaService,
    MediaCleanupService,
  ],
  exports: [ObjectStorage, StorageService, MediaService, UploadLimitsService],
})
export class StorageModule {}
