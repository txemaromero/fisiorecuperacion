import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// SWC conserva la metadata dels decoradors (emitDecoratorMetadata), imprescindible per a la DI de NestJS.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    projects: [
      {
        extends: true,
        // També les dades del seed (traduccions completes, prisma/*.spec.ts).
        test: { name: 'unit', include: ['src/**/*.spec.ts', 'prisma/**/*.spec.ts'] },
      },
      {
        // Tests e2e amb BD real: seqüencials, perquè comparteixen la mateixa BD.
        extends: true,
        test: {
          name: 'e2e',
          include: ['test/**/*.e2e-spec.ts'],
          globalSetup: ['test/global-setup.ts'],
          setupFiles: ['test/setup-env.ts'],
          fileParallelism: false,
          hookTimeout: 60_000,
          testTimeout: 30_000,
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/main.ts', 'src/generated/**'],
      thresholds: {
        // Cada servei de domini, com a mínim al 80 % (ADR-074); la resta, només a l'informe.
        'src/**/*.service.ts': { lines: 80, statements: 80, functions: 80, perFile: true },
      },
    },
  },
});
