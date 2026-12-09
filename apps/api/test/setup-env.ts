import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inject } from 'vitest';

// S'executa a cada worker abans dels tests: l'AppModule valida aquestes variables en arrencar.
process.env['DATABASE_URL'] = inject('databaseUrl');
process.env['MAIL_TRANSPORT'] = 'memory';
process.env['PUSH_DRIVER'] = 'memory';
// Els tests fan moltes peticions des de la mateixa IP; el límit es prova a part (auth.e2e-spec).
process.env['AUTH_RATE_LIMIT_PER_MINUTE'] = '100000';
process.env['RATE_LIMIT_PER_MINUTE'] = '100000';
// Les revocacions es llegeixen en arrencar; la sincronització periòdica es prova cridant `sync()`.
process.env['REVOCATION_SYNC_SECONDS'] = '0';
// Fitxers en un directori temporal (adaptador local, ADR-027); les URLs, sense el prefix del proxy.
process.env['STORAGE_DRIVER'] = 'local';
// Amb un segment amb punt inicial, com el `.data/storage` real (express `send` els rebutja per defecte).
process.env['STORAGE_LOCAL_DIR'] = join(mkdtempSync(join(tmpdir(), 'erehab-storage-')), '.storage');
process.env['MEDIA_PUBLIC_BASE_URL'] = '';
process.env['MEDIA_MAX_IMAGE_MB'] = '0.01';
// Les tasques nocturnes es criden directament amb un rellotge simulat.
process.env['JOBS_ENABLED'] = 'false';
