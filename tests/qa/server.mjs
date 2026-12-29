// A static server that behaves like the published site: the game sits in a
// sub-folder, names are matched with their exact capitals, and only files that
// would be in the repository are served.

import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

export const ROOT = fileURLToPath(new URL('../../', import.meta.url));
export const BASE = '/segovia-web-game/';

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.woff2': 'font/woff2', '.txt': 'text/plain',
};
const TEXT = new Set(['.html', '.js', '.mjs', '.css', '.json', '.txt']);

const published = () => new Set(execFileSync('git', ['ls-files', '-z', '-co', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8' })
  .split('\0').filter(Boolean));

/**
 * options: rate in bytes a second (a slow line, shared by every request) and
 * delay in milliseconds before each answer. `log` receives { path, status,
 * bytes, packed } for each request.
 */
export async function serve({ rate = 0, delay = 0, log = () => {} } = {}) {
  const files = published();
  let free = 0;

  async function send(response, body) {
    for (let at = 0; at < body.length; at += 4096) {
      const part = body.subarray(at, at + 4096);
      free = Math.max(free, Date.now()) + (part.length / rate) * 1000;
      await new Promise((done) => setTimeout(done, free - Date.now()));
      if (response.destroyed) return;
      response.write(part);
    }
    response.end();
  }

  const server = createServer(async (request, response) => {
    let path = decodeURIComponent(new URL(request.url, 'http://x').pathname);
    const miss = () => {
      log({ path, status: 404, bytes: 0, packed: 0 });
      response.writeHead(404).end();
    };
    if (!path.startsWith(BASE)) return miss();
    let name = path.slice(BASE.length);
    if (name === '' || name.endsWith('/')) name += 'index.html';
    if (!files.has(name)) return miss();
    const body = await readFile(join(ROOT, name));
    const type = extname(name);
    // GitHub Pages compresses text on the way; `packed` is roughly what travels.
    const packed = TEXT.has(type) ? gzipSync(body).length : body.length;
    log({ path: name, status: 200, bytes: body.length, packed });
    if (delay) await new Promise((done) => setTimeout(done, delay));
    const zip = rate && TEXT.has(type);
    response.writeHead(200, {
      'content-type': TYPES[type] ?? 'application/octet-stream',
      'cache-control': 'max-age=600',
      ...(zip ? { 'content-encoding': 'gzip' } : {}),
    });
    const out = zip ? gzipSync(body) : body;
    if (rate) return send(response, out);
    return response.end(out);
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    url: `${origin}${BASE}`,
    close: () => {
      server.closeAllConnections();
      server.close();
    },
  };
}
