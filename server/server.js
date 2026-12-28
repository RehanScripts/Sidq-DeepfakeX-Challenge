// Zero-dependency HTTP server. Every API call is POST /api/<method> with a JSON
// body, and maps straight to a method of SidqService.

import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SidqError, SidqService } from '../core/service.js';
import { createDemoService } from '../core/demo.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml' };
const MAX_BODY = 10_000;
const METHODS = new Set(SidqService.PUBLIC);
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
};

async function readBody(req) {
  let size = 0;
  const parts = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > MAX_BODY) throw new SidqError('too-large', 'Request is too large.', 413);
    parts.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch { throw new SidqError('bad-json', 'Body must be a JSON object.'); }
}

export function createApp(service) {
  const json = (res, status, data) => {
    res.writeHead(status, { ...HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(data));
  };

  return createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (path.startsWith('/api/')) {
        const method = path.slice(5);
        if (!METHODS.has(method)) throw new SidqError('not-found', 'Unknown method.', 404);
        if (req.method !== 'POST') throw new SidqError('use-post', 'Use POST.', 405);
        const body = await readBody(req);
        const token = req.headers.authorization?.replace(/^Bearer /, '');
        return json(res, 200, await service[method]({ ...body, token }));
      }
      // Tells the page to use this server instead of its built-in copy of the service.
      if (path === '/app/mode.js') {
        res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
        return res.end('export const HAS_SERVER = true;\n');
      }
      // Only the page, the app and the shared core are public.
      const file = normalize(path === '/' ? 'index.html' : path.slice(1));
      if (file !== 'index.html' && !file.startsWith(`app${sep}`) && !file.startsWith(`core${sep}`)) {
        throw new SidqError('not-found', 'Not found.', 404);
      }
      const data = await readFile(join(ROOT, file)).catch(() => { throw new SidqError('not-found', 'Not found.', 404); });
      res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(data);
    } catch (e) {
      if (e instanceof SidqError) return json(res, e.status, { error: e.code, message: e.message });
      if (e instanceof URIError) return json(res, 400, { error: 'bad-url', message: 'Bad URL.' });
      console.error(e);
      json(res, 500, { error: 'server', message: 'Something went wrong.' });
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const port = Number(process.env.PORT) || 3000;
  const origin = process.env.ORIGIN || `http://localhost:${port}`;
  const service = await createDemoService({ origin, rpId: new URL(origin).hostname });
  // Demo sign-in is open to anyone, so listen on this computer only unless told otherwise.
  createApp(service).listen(port, process.env.HOST || '127.0.0.1', () => console.log(`Sidq demo: ${origin}`));
}
