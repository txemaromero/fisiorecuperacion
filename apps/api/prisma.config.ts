import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig } from 'prisma/config';

// Prisma 7 ja no carrega l'.env automàticament. El de l'arrel del monorepo té DATABASE_URL;
// si la variable ja és a l'entorn (CI, Docker, tests), té prioritat.
const rootEnv = resolve(__dirname, '../../.env');
if (!process.env['DATABASE_URL'] && existsSync(rootEnv)) {
  process.loadEnvFile(rootEnv);
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
    seed: 'tsx prisma/seed.ts',
  },
  // Només el fan servir les ordres de migració; `prisma generate` funciona sense BD.
  datasource: { url: process.env['DATABASE_URL'] },
});
