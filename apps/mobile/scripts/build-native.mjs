/**
 * Build web de l'app per als projectes nadius i `cap sync` (ADR-070, DEPLOY.md):
 *
 *   ER_API_URL=https://api.example.cat pnpm --filter @e-rehab/mobile build:native android
 *   ER_API_URL=http://10.0.2.2:3000     pnpm --filter @e-rehab/mobile build:native android  # emulador
 *
 * Variables:
 *   ER_API_URL        URL absoluta de l'API (obligatòria: a l'app nativa no hi ha el proxy de `/api`).
 *   ER_PUSH_ENABLED   `true` per registrar el dispositiu per als avisos push (cal Firebase configurat).
 *   ER_SELFTEST       `true` només a la CI: l'app es comprova sola en arrencar (ADR-080). Mai per publicar.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const appDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const platforms = process.argv.slice(2);
if (platforms.some((p) => !['android', 'ios'].includes(p))) {
  console.error('Ús: build:native [android] [ios]');
  process.exit(1);
}

const apiUrl = process.env['ER_API_URL'];
if (!apiUrl || !/^https?:\/\/[^/]+/.test(apiUrl)) {
  console.error('Cal ER_API_URL amb la URL absoluta de l’API (p. ex., https://api.example.cat).');
  process.exit(1);
}
const push = process.env['ER_PUSH_ENABLED'] === 'true';
const selftest = process.env['ER_SELFTEST'] === 'true';

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: appDir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

// Els valors de `--define` són expressions JavaScript: la URL va entre cometes (JSON).
const quote = (value) =>
  process.platform === 'win32' ? `"${value.replaceAll('"', '\\"')}"` : value;
run('pnpm', [
  'exec',
  'ng',
  'build',
  '--configuration',
  'production',
  '--define',
  quote(`ER_API_URL=${JSON.stringify(apiUrl.replace(/\/+$/, ''))}`),
  '--define',
  quote(`ER_PUSH_ENABLED=${push}`),
  '--define',
  quote(`ER_SELFTEST=${selftest}`),
]);
for (const platform of platforms.length > 0 ? platforms : ['android', 'ios']) {
  run('pnpm', ['exec', 'cap', 'sync', platform]);
}
