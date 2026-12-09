/**
 * Servidor estàtic mínim per a l'e2e de rendiment (`pnpm perf`): serveix el build de producció de l'app
 * com ho faria un servidor de debò (gzip per a html/js/css, `index.html` per a les rutes de l'SPA) i
 * respon `503` a `/api/*`: la prova mesura l'arrencada de l'app, no l'API.
 *
 *   node e2e/perf/serve.mjs <directori> <port>
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';

const root = resolve(process.argv[2] ?? 'apps/mobile/dist/mobile/browser');
const port = Number(process.argv[3] ?? 8200);

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.mp4': 'video/mp4',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg']);

/** Fitxers ja llegits (i comprimits): la mesura no ha d'incloure la lectura del disc ni el gzip. */
const cache = new Map();

async function load(file) {
  let entry = cache.get(file);
  if (!entry) {
    const body = await readFile(file);
    entry = { body, gzip: COMPRESSIBLE.has(extname(file)) ? gzipSync(body, { level: 6 }) : null };
    cache.set(file, entry);
  }
  return entry;
}

/** Fitxer que correspon a la ruta: el mateix, o `index.html` per a les rutes de l'SPA (sense extensió). */
async function resolveFile(pathname) {
  const relative = normalize(decodeURIComponent(pathname)).replace(/^[\\/]+/, '');
  const file = join(root, relative);
  if (file !== root && !file.startsWith(root + sep)) return null;
  try {
    if ((await stat(file)).isFile()) return file;
  } catch {
    // No existeix: potser és una ruta de l'SPA.
  }
  return extname(relative) === '' ? join(root, 'index.html') : null;
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(503, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ statusCode: 503, message: 'Sense API a la prova de rendiment' }));
    return;
  }
  const file = await resolveFile(url.pathname);
  if (!file) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = extname(file);
  const { body, gzip } = await load(file);
  const headers = {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    // Els noms dels fitxers del build porten el hash; l'HTML s'ha de revalidar sempre.
    'cache-control': ext === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable',
    vary: 'accept-encoding',
  };
  const acceptsGzip = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
  if (gzip && acceptsGzip) {
    res.writeHead(200, { ...headers, 'content-encoding': 'gzip', 'content-length': gzip.length });
    res.end(req.method === 'HEAD' ? undefined : gzip);
  } else {
    res.writeHead(200, { ...headers, 'content-length': body.length });
    res.end(req.method === 'HEAD' ? undefined : body);
  }
});

server.listen(port, () => {
  console.log(`perf: ${root} a http://localhost:${port}`);
});
