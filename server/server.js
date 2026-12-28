// HTTP server with no dependencies.
//   /                 resident app (or the guided demo in demo mode)
//   /staff            staff portal
//   /api/<method>     used by both apps
//   /v1/...           used by an organisation's own phone system, see docs/INTEGRATION.md
//   /healthz /readyz  used by monitoring

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ACCESS, SidqError, SidqService } from '../core/service.js';
import { createDemoService } from '../core/demo.js';
import { createVault } from '../core/vault.js';
import { SqliteStore } from './sqlite-store.js';
import { IdentityProvider } from './identity.js';
import { loadConfig } from './config.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const MAX_BODY = 10_000;
const SIGN_IN = new Set(['staffBegin', 'staffEnrol', 'staffSignIn']);
const bad = (code, message, status) => { throw new SidqError(code, message, status); };

async function readBody(req) {
  let size = 0;
  const parts = [];
  for await (const chunk of req) {
    if ((size += chunk.length) > MAX_BODY) bad('too-large', 'Request is too large.', 413);
    parts.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(parts).toString('utf8') || '{}');
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error();
    return body;
  } catch { return bad('bad-json', 'Body must be a JSON object.'); }
}

class Limiter {
  #seen = new Map(); #minute = 0;
  allow(key, max) {
    const minute = Math.floor(Date.now() / 60_000);
    if (minute !== this.#minute) { this.#seen.clear(); this.#minute = minute; }
    const n = (this.#seen.get(key) ?? 0) + 1;
    this.#seen.set(key, n);
    return n <= max;
  }
}

export function createApp(service, { origin, identity = null, trustProxy = false, signInsPerMinute = 60, requestsPerMinute = 1200, log = () => {} }) {
  const secure = origin.startsWith('https:');
  const cookieName = (kind) => `${secure ? '__Host-' : ''}sidq-${kind}`;
  const cookie = (kind, value, maxAge, sameSite = 'Strict') =>
    `${cookieName(kind)}=${value}; Path=/; HttpOnly; SameSite=${sameSite}; Max-Age=${maxAge}${secure ? '; Secure' : ''}`;
  const limiter = new Limiter();
  const headers = {
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Opener-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
    ...(secure && { 'Strict-Transport-Security': 'max-age=31536000; includeSubDomains' }),
  };
  const send = (res, status, data, extra = {}) => {
    res.writeHead(status, { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra });
    res.end(JSON.stringify(data));
  };
  const redirect = (res, location, cookies = []) => {
    res.writeHead(303, { ...headers, Location: location, 'Cache-Control': 'no-store', 'Set-Cookie': cookies });
    res.end();
  };
  const readCookie = (req, kind) => (req.headers.cookie ?? '').split(/;\s*/).find((c) => c.startsWith(`${cookieName(kind)}=`))?.slice(cookieName(kind).length + 1);
  const bearer = (req) => /^Bearer (.+)$/.exec(req.headers.authorization ?? '')?.[1];

  async function api(req, res, method) {
    if (!Object.hasOwn(ACCESS, method)) bad('not-found', 'Unknown method.', 404);
    if (req.method !== 'POST') bad('use-post', 'Use POST.', 405);
    if (SIGN_IN.has(method) && !limiter.allow(`in:${req.ip}`, signInsPerMinute)) bad('slow-down', 'Too many attempts. Wait a minute.', 429);
    const params = await readBody(req);

    // Web pages use a cookie that scripts cannot read. The extra header proves the
    // request came from our own page, because other sites cannot send it.
    const fromWeb = req.headers['x-sidq-web'] === '1' && (!req.headers.origin || req.headers.origin === origin);
    const kind = ACCESS[method] === 'resident' || method === 'demoResidentSignIn' ? 'resident' : 'staff';
    const token = bearer(req) ?? (fromWeb ? readCookie(req, kind) : undefined);
    const result = await service.handle(method, params, token);

    if (fromWeb && result?.token) {
      const { token: fresh, ...rest } = result;
      const maxAge = Math.floor((kind === 'staff' ? service.config.staffSessionMs : service.config.residentSessionMs) / 1000);
      return send(res, 200, rest, { 'Set-Cookie': cookie(kind, fresh, maxAge) });
    }
    const signedOut = ['staffSignOut', 'residentSignOut', 'deleteMyData'].includes(method);
    return send(res, 200, result, signedOut ? { 'Set-Cookie': cookie(kind, '', 0) } : {});
  }

  async function system(req, res, path) {
    if (path === '/v1/keys' && req.method === 'GET') return send(res, 200, { keys: service.info().keys });
    if (req.method !== 'POST') bad('use-post', 'Use POST.', 405);
    const end = /^\/v1\/calls\/([\w-]+)\/end$/.exec(path);
    if (end) return send(res, 200, await service.endCallFromSystem(bearer(req), end[1]));
    if (path === '/v1/calls') return send(res, 201, await service.registerCallFromSystem(bearer(req), await readBody(req)));
    return bad('not-found', 'Not found.', 404);
  }

  async function signIn(req, res, url) {
    if (!identity || req.method !== 'GET') bad('not-found', 'Not found.', 404);
    if (!limiter.allow(`in:${req.ip}`, signInsPerMinute)) bad('slow-down', 'Too many attempts. Wait a minute.', 429);
    if (url.pathname === '/auth/login') {
      const { url: target, state } = identity.begin(url.searchParams.get('lang'));
      return redirect(res, target, [cookie('state', state, 600, 'Lax')]);
    }
    if (url.pathname !== '/auth/callback') bad('not-found', 'Not found.', 404);
    const clear = cookie('state', '', 0, 'Lax');
    try {
      const { token } = await identity.finish({ code: url.searchParams.get('code'), state: url.searchParams.get('state'), cookieState: readCookie(req, 'state') });
      return redirect(res, '/', [clear, cookie('resident', token, Math.floor(service.config.residentSessionMs / 1000))]);
    } catch (e) {
      if (!(e instanceof SidqError)) throw e;
      log({ event: 'resident-sign-in-failed', code: e.code });
      return redirect(res, `/?problem=${e.code}`, [clear]);
    }
  }

  async function page(req, res, path) {
    if (req.method !== 'GET' && req.method !== 'HEAD') bad('use-get', 'Use GET.', 405);
    // Tells the pages to use this server instead of their built-in copy of the service.
    if (path === '/app/mode.js') {
      res.writeHead(200, { ...headers, 'Content-Type': TYPES['.js'], 'Cache-Control': 'no-cache' });
      return res.end('export const HAS_SERVER = true;\n');
    }
    const pages = { '/': service.demo ? 'index.html' : 'resident.html', '/staff': 'staff.html', '/staff.html': 'staff.html', '/resident.html': 'resident.html' };
    const file = pages[path] ?? normalize(path.slice(1));
    if (!pages[path] && !file.startsWith(`app${sep}`) && !file.startsWith(`core${sep}`)) bad('not-found', 'Not found.', 404);
    const data = await readFile(join(ROOT, file)).catch(() => bad('not-found', 'Not found.', 404));
    res.writeHead(200, { ...headers, 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
    return res.end(req.method === 'HEAD' ? undefined : data);
  }

  return createServer(async (req, res) => {
    const id = randomUUID(), started = performance.now();
    const forwarded = trustProxy ? req.headers['x-forwarded-for']?.split(',').at(-1).trim() : null;
    req.ip = forwarded || req.socket.remoteAddress;
    res.setHeader('X-Request-Id', id);
    let path = '';
    try {
      const url = new URL(req.url, 'http://x');
      path = decodeURIComponent(url.pathname);
      if (path === '/healthz') return send(res, 200, { ok: true });
      if (path === '/readyz') { service.store.count('keys', { state: 'active' }); return send(res, 200, { ok: true }); }
      if (!limiter.allow(`all:${req.ip}`, requestsPerMinute)) bad('slow-down', 'Too many requests. Wait a minute.', 429);
      if (path.startsWith('/api/')) return await api(req, res, path.slice(5));
      if (path.startsWith('/v1/')) return await system(req, res, path);
      if (path.startsWith('/auth/')) return await signIn(req, res, url);
      return await page(req, res, path);
    } catch (e) {
      if (e instanceof SidqError) return send(res, e.status, { error: e.code, message: e.message });
      if (e instanceof URIError || e.code === 'ERR_INVALID_URL') return send(res, 400, { error: 'bad-url', message: 'Bad URL.' });
      log({ level: 'error', id, error: e.stack });
      return send(res, 500, { error: 'server', message: 'Something went wrong.', id });
    } finally {
      // No phone numbers, names or tokens are ever logged. The address is logged only for refused requests.
      const refused = [401, 403, 429].includes(res.statusCode);
      if (path.startsWith('/api/') || path.startsWith('/v1/') || res.statusCode >= 500) {
        log({ id, method: req.method, path: path.slice(0, 80), status: res.statusCode, ms: Math.round(performance.now() - started), ...(refused && { ip: req.ip }) });
      }
    }
  });
}

export async function openService(config) {
  process.umask(0o077); // only this user may read the database files
  const { origin, database, masterKey, catalog } = config;
  return SidqService.create({ store: new SqliteStore(database), vault: await createVault(masterKey), catalog, origin, rpId: new URL(origin).hostname });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const config = loadConfig();
    const demo = config.mode === 'demo';
    const service = demo ? await createDemoService({ origin: config.origin, rpId: new URL(config.origin).hostname }) : await openService(config);
    const identity = demo ? null : new IdentityProvider(service, config.identity, `${config.origin}/auth/callback`);
    const log = demo ? () => {} : (entry) => console.log(JSON.stringify({ time: new Date().toISOString(), ...entry }));
    const server = createApp(service, { ...config, identity, log });
    server.requestTimeout = 30_000;
    server.listen(config.port, config.host, () => console.log(demo ? `Sidq demo: ${config.origin}` : JSON.stringify({ time: new Date().toISOString(), event: 'started', origin: config.origin })));
    const timer = setInterval(() => service.cleanUp(), 5 * 60_000);
    for (const signal of ['SIGINT', 'SIGTERM']) {
      process.once(signal, () => { clearInterval(timer); server.close(() => { service.store.close(); process.exit(0); }); server.closeIdleConnections(); setTimeout(() => process.exit(0), 10_000).unref(); });
    }
  } catch (e) {
    console.error(`Sidq could not start. ${e.message}`);
    process.exit(1);
  }
}
