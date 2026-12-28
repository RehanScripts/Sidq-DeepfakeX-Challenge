import test from 'node:test';
import assert from 'node:assert/strict';
import { ACCESS } from '../core/service.js';
import { call, code, fakePasskey, MIN, setup, setupProduction } from './helpers.js';

const invite = (service, more = {}) => service.createStaff({ id: 'A-1', name: 'Admin', org: 'dubai-police', department: 'traffic', role: 'admin', ...more }, 'operator');
const signIn = async (service, staffId, device, options) => {
  const { challenge } = await service.handle('staffBegin', { staffId });
  return service.handle('staffSignIn', { staffId, proof: await device.approve(challenge, options) });
};

test('each role can do its own work and nothing else', async () => {
  const s = await setup();
  const people = { officer: s.officer, supervisor: s.supervisor, admin: s.admin, resident: s.mother };
  for (const [method, access] of Object.entries(ACCESS)) {
    if (typeof access === 'string' && ['public', 'demo'].includes(access)) continue;
    for (const [role, run] of Object.entries(people)) {
      const allowed = Array.isArray(access) ? access.includes(role) : access === 'staff' ? role !== 'resident' : role === 'resident';
      if (allowed) continue;
      await assert.rejects(run(method, {}), (e) => ['signed-out', 'not-allowed'].includes(e.code), `${role} must not reach ${method}`);
    }
    await assert.rejects(s.service.handle(method, {}, null), code('signed-out'), `${method} needs a session`);
  }
});

test('methods that are not listed cannot be called', async () => {
  const { service } = await setup();
  for (const m of ['createStaff', 'openSession', 'openResidentSession', 'constructor', 'saveCall', '__proto__']) await assert.rejects(service.handle(m, {}), code('not-found'));
});

test('demo sign-in does not exist in production', async () => {
  const { service } = await setupProduction();
  for (const m of ['demoStaffSignIn', 'demoResidentSignIn', 'seedDemoReports']) await assert.rejects(service.handle(m, {}), code('not-found'));
  const { setupCode } = await invite(service);
  await assert.rejects(service.handle('staffEnrol', { staffId: 'A-1', setupCode, passkey: { ...(await fakePasskey()), type: 'demo-key' } }), code('bad-input'));
});

test('staff set up a passkey with a one-time code, then sign in with it', async () => {
  const { service } = await setupProduction();
  const { setupCode } = await invite(service), device = await fakePasskey();
  await assert.rejects(service.handle('staffEnrol', { staffId: 'A-1', setupCode: 'WRONG', passkey: device }), code('bad-login'));
  await service.handle('staffEnrol', { staffId: 'A-1', setupCode: setupCode.toLowerCase(), passkey: device });
  await assert.rejects(service.handle('staffEnrol', { staffId: 'A-1', setupCode, passkey: await fakePasskey('credential-2') }), code('bad-login'));
  const { token } = await signIn(service, 'A-1', device);
  assert.equal((await service.handle('staffMe', {}, token)).role, 'admin');
});

test('setup codes expire', async () => {
  const { service, clock } = await setupProduction();
  const { setupCode } = await invite(service);
  clock.pass(24 * 60 * MIN);
  await assert.rejects(service.handle('staffEnrol', { staffId: 'A-1', setupCode, passkey: await fakePasskey() }), code('bad-login'));
});

test('sign-in rejects replays, look-alike sites, missing fingerprints and other people’s passkeys', async () => {
  const { service, clock } = await setupProduction();
  const device = await fakePasskey(), other = await fakePasskey('credential-2');
  await service.handle('staffEnrol', { staffId: 'A-1', setupCode: (await invite(service)).setupCode, passkey: device });
  await service.handle('staffEnrol', { staffId: 'A-2', setupCode: (await invite(service, { id: 'A-2' })).setupCode, passkey: other });
  for (const options of [{ origin: 'https://evil.example' }, { rpId: 'evil.example' }, { flags: 0x01 }]) await assert.rejects(signIn(service, 'A-1', device, options), code('bad-login'));
  await assert.rejects(signIn(service, 'A-1', other), code('bad-login'));
  const { challenge } = await service.handle('staffBegin', { staffId: 'A-1' });
  const proof = await device.approve(challenge);
  await service.handle('staffSignIn', { staffId: 'A-1', proof });
  await assert.rejects(service.handle('staffSignIn', { staffId: 'A-1', proof }), code('bad-login'));
  const late = await service.handle('staffBegin', { staffId: 'A-1' });
  clock.pass(4 * MIN);
  await assert.rejects(service.handle('staffSignIn', { staffId: 'A-1', proof: await device.approve(late.challenge) }), code('bad-login'));
});

test('sign-in does not reveal which staff IDs exist', async () => {
  const { service } = await setupProduction();
  const [a, b] = [await service.handle('staffBegin', { staffId: 'nobody' }), await service.handle('staffBegin', { staffId: 'nobody' })];
  assert.equal(a.passkeys.length, 1);
  assert.deepEqual(a.passkeys, b.passkeys);
});

test('idle and old staff sessions end', async () => {
  const { clock, officer } = await setup();
  for (let i = 0; i < 3; i++) { clock.pass(20 * MIN); await officer('staffMe'); }
  clock.pass(31 * MIN);
  await assert.rejects(officer('staffMe'), code('signed-out'));
});

test('suspending an officer signs them out and ends their calls at once', async () => {
  const { officer, supervisor, mother } = await setup();
  await officer('registerCall', call());
  await supervisor('setStaffStatus', { id: 'DP-1042', status: 'suspended' });
  await assert.rejects(officer('registerCall', call()), code('signed-out'));
  assert.deepEqual(await mother('checkCall'), []);
});

test('nobody can change their own account, and supervisors cannot touch administrators', async () => {
  const { supervisor, admin } = await setup();
  await assert.rejects(admin('setStaffStatus', { id: 'DP-0001', status: 'suspended' }), code('not-allowed'));
  await assert.rejects(admin('renewInvite', { id: 'DP-0001' }), code('not-allowed'));
  await assert.rejects(supervisor('setStaffStatus', { id: 'DP-0001', status: 'suspended' }), code('not-allowed'));
});

test('one organisation cannot see or change another', async () => {
  const { service, store, officer, as } = await setup();
  for (const role of ['supervisor', 'admin']) store.insert('staff', { id: `BK-${role}`, name: 'Bank', org: 'demo-bank', department: 'cards', role, status: 'active' });
  const bankBoss = await as('demoStaffSignIn', { staffId: 'BK-supervisor' }), bankAdmin = await as('demoStaffSignIn', { staffId: 'BK-admin' });
  const { callId } = await officer('registerCall', call());
  assert.deepEqual(await bankBoss('orgCalls'), []);
  await assert.rejects(bankBoss('endCall', { callId }), code('not-found'));
  await assert.rejects(bankAdmin('renewInvite', { id: 'DP-1042' }), code('not-found'));
  assert.ok((await bankAdmin('auditTrail')).entries.every((e) => !e.actor.startsWith('DP')));
  assert.equal(service.store.get('staff', 'DP-1042').status, 'active');
});

test('a phone system registers calls with its own key', async () => {
  const { service, admin, mother } = await setup();
  const { id, secret } = await admin('createIntegration', { name: 'Contact centre', department: 'traffic' });
  assert.ok(!JSON.stringify(service.store.list('integrations')).includes(secret), 'the key itself is not stored');
  const first = await service.registerCallFromSystem(secret, { ...call(), agent: 'agent-7', externalId: 'c-1' });
  assert.equal((await service.registerCallFromSystem(secret, { ...call(), agent: 'agent-7', externalId: 'c-1' })).callId, first.callId, 'a retry does not make a second record');
  assert.equal((await mother('checkCall')).length, 1);
  await service.endCallFromSystem(secret, first.callId);
  assert.equal((await mother('checkCall')).length, 0);
  await admin('revokeIntegration', { id });
  await assert.rejects(service.registerCallFromSystem(secret, call()), code('signed-out'));
  await assert.rejects(service.registerCallFromSystem(undefined, call()), code('signed-out'));
});

test('the audit log shows changed and missing entries', async () => {
  const { service, store, officer } = await setup();
  for (let i = 0; i < 3; i++) await officer('registerCall', call());
  assert.equal((await service.audit.check()).intact, true);
  store.update('audit', '2', { actor: 'someone-else' });
  assert.deepEqual(await service.audit.check(), { intact: false, brokenAt: 2 });
});
