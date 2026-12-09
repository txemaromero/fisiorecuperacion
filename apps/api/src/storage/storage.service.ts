import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Env } from '../config/env';
import { ObjectStorage } from './object-storage';

/** Façana de l'emmagatzematge: afegeix la caducitat configurada a les URLs i prepara el bucket. */
@Injectable()
export class StorageService implements OnModuleInit {
  private readonly logger = new Logger(StorageService.name);
  private readonly ttlMs: number;

  constructor(
    readonly backend: ObjectStorage,
    config: ConfigService<Env, true>,
  ) {
    this.ttlMs = config.get('MEDIA_URL_TTL_SECONDS', { infer: true }) * 1000;
  }

  /** Si el bucket encara no està disponible (MinIO arrencant), ho torna a provar `/health/ready`. */
  async onModuleInit(): Promise<void> {
    try {
      await this.backend.ensureReady();
    } catch (error) {
      this.logger.warn(`L'emmagatzematge encara no està disponible: ${(error as Error).message}`);
    }
  }

  readUrl(key: string): Promise<string> {
    return this.backend.readUrl(key, new Date(Date.now() + this.ttlMs));
  }

  healthCheck(): Promise<void> {
    return this.backend.ensureReady();
  }
}
