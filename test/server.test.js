import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/server.js';
import { IdentityProvider } from '../server/identity.js';
import { loadConfig } from '../server/config.js';
import { createMock } from '../scripts/mock-uaepass.js';
import { call, MOTHER, ORIGIN, setup, setupProduction } from './helpers.js';

const listen = async (server) => { await new Promise((r) => server.listen(0, '127.0.0.1', r)); return `http://127.0.0.1:${server.address().port}`; };
const servers = [], logs = [];
let demo, demoBase, live, liveBase;

before(async () => {
  demo = await setup();
  servers.push(createApp(demo.service, { origin: ORIGIN }));
  demoBase = await listen(servers.at(-1));

  servers.push(createMock());
  const mock = await listen(servers.at(-1));
  live = await setupProduction();
  const env = { SIDQ_MODE: 'production', SIDQ_ORIGIN: 'https://sidq.example', SIDQ_DATABASE: 'x', SIDQ_MASTER_KEY: Buffer.alloc(32).toString('base64'), SIDQ_CATALOG: new URL('../config/catalog.example.json', import.meta.url).pathname,
    IDENTITY_PROVIDER: 'uaepass-mock', IDENTITY_BASE_URL: mock, IDENTITY_CLIENT_ID: 'sidq-trial', IDENTITY_CLIENT_SECRET: 'sidq-trial-secret' };
  const { identity } = loadConfig(env);
  servers.push(createApp(live.service, { origin: 'https://sidq.example', identity: new IdentityProvider(live.service, identity, 'https://sidq.example/auth/callback'), signInsPerMinute: 25, log: (e) => logs.push(JSON.stringify(e)) }));
  liveBase = await listen(servers.at(-1));
});
after(() => servers.forEach((s) => { s.closeAllConnections(); s.close(); }));

const post = async (path, body, headers = {}, base = demoBase) => {
  const res = await fetch(base + path, { method: 'POST', body: JSON.stringify(body ?? {}), headers });
  return { status: res.status, body: await res.json(), cookie: res.headers.get('set-cookie') };
};
const bearer = (token) => ({ authorization: `Bearer ${token}` });

test('an official call works over HTTP, and a token in the body is ignored', async () => {
  const { body: { token } } = await post('/api/demoStaffSignIn', { staffId: 'DP-1042' });
  assert.equal((await post('/api/registerCall', { ...call(), token })).status, 401);
  assert.equal((await post('/api/registerCall', call(), bearer(token))).status, 200);
  const resident = (await post('/api/demoResidentSignIn', { phone: MOTHER })).body.token;
  assert.equal((await post('/api/checkCall', {}, bearer(resident))).body.length, 1);
});

test('web sessions use a cookie that scripts and other sites cannot use', async () => {
  const web = { 'x-sidq-web': '1' };
  const { body, cookie } = await post('/api/demoStaffSignIn', { staffId: 'DP-1042' }, web);
  assert.equal(body.token, undefined, 'the page never sees the token');
  assert.match(cookie, /HttpOnly; SameSite=Strict/);
  const session = { cookie: cookie.split(';')[0] };
  assert.equal((await post('/api/staffMe', {}, { ...web, ...session })).status, 200);
  assert.equal((await post('/api/staffMe', {}, session)).status, 401, 'needs the header only our page can send');
  assert.equal((await post('/api/staffMe', {}, { ...web, ...session, origin: 'https://evil.example' })).status, 401);
  assert.match((await post('/api/staffSignOut', {}, { ...web, ...session })).cookie, /Max-Age=0/);
  assert.equal((await post('/api/staffMe', {}, { ...web, ...session })).status, 401);
});

test('a phone system can register and end a call', async () => {
  const { secret } = await demo.admin('createIntegration', { name: 'Centre', department: 'traffic' });
  const made = await post('/v1/calls', { ...call(), agent: 'a-1', externalId: 'x-1' }, bearer(secret));
  assert.equal(made.status, 201);
  assert.equal((await post(`/v1/calls/${made.body.callId}/end`, {}, bearer(secret))).body.ended, true);
  assert.equal((await post('/v1/calls', call(), bearer('wrong'))).status, 401);
  assert.equal((await (await fetch(`${demoBase}/v1/keys`)).json()).keys.length, 1);
});

test('private files and internal methods are not reachable', async () => {
  for (const p of ['/package.json', '/server/server.js', '/config/catalog.example.json', '/app/..%2fpackage.json', '/%2e%2e/etc/passwd', '/trial/master-key']) assert.equal((await fetch(demoBase + p)).status, 404, p);
  for (const m of ['createStaff', 'constructor', 'openSession']) assert.equal((await post(`/api/${m}`)).status, 404);
  for (const p of ['/', '/staff', '/resident.html', '/healthz', '/readyz', '/app/style.css']) assert.equal((await fetch(demoBase + p)).status, 200, p);
});

test('bad input gets a clear error, not a crash', async () => {
  assert.equal((await fetch(`${demoBase}/api/info`)).status, 405);
  assert.equal((await fetch(`${demoBase}/api/info`, { method: 'POST', body: '{' })).status, 400);
  assert.equal((await fetch(`${demoBase}/api/info`, { method: 'POST', body: 'x'.repeat(20_000) })).status, 413);
  for (const body of [{ staffId: {} }, { staffId: ['a'] }, { staffId: 'DP-1042', proof: { challenge: 5 } }]) assert.equal((await post('/api/staffSignIn', body)).status, 401);
});

test('residents sign in through UAE PASS, and basic accounts are refused', async () => {
  const signIn = async (person) => {
    const start = await fetch(`${liveBase}/auth/login?lang=ar`, { redirect: 'manual' });
    const target = new URL(start.headers.get('location'));
    assert.equal(target.searchParams.get('ui_locales'), 'ar');
    target.searchParams.set('person', person);
    const back = new URL((await fetch(target, { redirect: 'manual' })).headers.get('location'));
    const cookie = start.headers.get('set-cookie').split(';')[0];
    return { back, cookie, finish: (headers = { cookie }) => fetch(`${liveBase}${back.pathname}${back.search}`, { redirect: 'manual', headers }) };
  };
  const ok = await signIn(0), done = await ok.finish();
  assert.equal(done.headers.get('location'), '/');
  const session = done.headers.getSetCookie().find((c) => c.startsWith('__Host-sidq-resident='));
  assert.match(session, /HttpOnly; SameSite=Strict; .*Secure/);
  const me = await post('/api/residentMe', {}, { 'x-sidq-web': '1', cookie: session.split(';')[0] }, liveBase);
  assert.equal(me.body.name, 'Mariam Example');
  assert.equal(me.body.residentRef, await live.service.residentRef(MOTHER));

  assert.match((await ok.finish()).headers.get('location'), /problem=sign-in-failed/, 'the same answer cannot be used twice');
  assert.match((await (await signIn(1)).finish({})).headers.get('location'), /problem=sign-in-failed/, 'another browser cannot finish the sign-in');
  assert.match((await (await signIn(2)).finish()).headers.get('location'), /problem=basic-account/);
});

test('repeated sign-in attempts are slowed down, and logs hold no personal data', async () => {
  let last;
  for (let i = 0; i < 40; i++) last = await post('/api/staffBegin', { staffId: 'secret-id' }, {}, liveBase);
  assert.equal(last.status, 429);
  const text = logs.join('\n');
  assert.ok(text.includes('"status":429'));
  for (const word of ['secret-id', 'Mariam', '500000042']) assert.ok(!text.includes(word), word);
});

test('production refuses unsafe settings', () => {
  const good = { SIDQ_MODE: 'production', SIDQ_ORIGIN: 'https://sidq.example', SIDQ_DATABASE: 'x', SIDQ_CATALOG: new URL('../config/catalog.example.json', import.meta.url).pathname, SIDQ_MASTER_KEY: Buffer.alloc(32).toString('base64') };
  assert.equal(loadConfig(good).origin, 'https://sidq.example');
  for (const [name, value, message] of [['SIDQ_ORIGIN', 'http://sidq.example', /https/], ['SIDQ_MASTER_KEY', 'c2hvcnQ=', /32 bytes/], ['SIDQ_DATABASE', undefined, /SIDQ_DATABASE/], ['SIDQ_MODE', 'test', /must be/]]) assert.throws(() => loadConfig({ ...good, [name]: value }), message);
  assert.throws(() => loadConfig(good).identity, /IDENTITY_CLIENT_ID/);
});
