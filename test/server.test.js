import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoService } from '../core/demo.js';
import { createApp } from '../server/server.js';
import { call, MOTHER, ORIGIN, RP_ID } from './helpers.js';

let app, base;
before(async () => {
  app = createApp(await createDemoService({ origin: ORIGIN, rpId: RP_ID }));
  await new Promise((r) => app.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${app.address().port}`;
});
after(() => app.close());

const api = async (method, body, token) => {
  const res = await fetch(`${base}/api/${method}`, { method: 'POST', body: JSON.stringify(body ?? {}),
    headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: res.status, body: await res.json() };
};

test('a full official call works over HTTP', async () => {
  const officer = (await api('staffSignIn', { staffId: 'DP-1042', pin: '481516' })).body;
  const resident = (await api('residentSignIn', { phone: MOTHER })).body;
  assert.equal((await api('checkCall', {}, resident.token)).body.length, 0);
  await api('registerCall', call(), officer.token);
  assert.equal((await api('checkCall', {}, resident.token)).body[0].record.reason, 'accident-report');
});

test('internal methods and private files are not reachable', async () => {
  for (const m of ['addStaff', 'addResident', 'constructor', 'residentRef']) assert.equal((await api(m)).status, 404);
  for (const p of ['/package.json', '/server/server.js', '/app/..%2fpackage.json', '/%2e%2e/etc/passwd']) {
    assert.equal((await fetch(base + p)).status, 404, p);
  }
});

test('a token in the body is ignored', async () => {
  const officer = (await api('staffSignIn', { staffId: 'DP-1042', pin: '481516' })).body;
  assert.equal((await api('registerCall', { ...call(), token: officer.token })).status, 401);
});

test('bad input gets a clear error, not a crash', async () => {
  assert.equal((await fetch(`${base}/api/info`)).status, 405);
  assert.equal((await fetch(`${base}/api/info`, { method: 'POST', body: '{' })).status, 400);
  assert.equal((await fetch(`${base}/api/info`, { method: 'POST', body: 'x'.repeat(20_000) })).status, 413);
  assert.equal((await fetch(`${base}/`)).status, 200);
});
