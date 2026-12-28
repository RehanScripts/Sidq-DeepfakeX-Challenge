import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyPair, importPublicKey } from '../core/crypto.js';
import { createRecord, verifyRecord } from '../core/records.js';
import { call, MOTHER, setup, STRANGER } from './helpers.js';

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);

test('a registered call is verified on the resident’s device', async () => {
  const { service, clock, officer, mother } = await setup();
  await service.registerCall({ token: officer.token, ...call() });
  const [signed] = service.checkCall({ token: mother.token });
  const key = await importPublicKey(mother.publicKey);
  assert.deepEqual(await verifyRecord(signed, key, { residentRef: mother.residentRef, now: clock.t }), { ok: true, code: 'verified' });
  assert.equal(signed.record.org, 'dubai-police');
  assert.ok(!JSON.stringify(signed).includes(MOTHER.slice(4)), 'the phone number is not in the record');
});

test('no registered call means nothing to show', async () => {
  const { service, mother } = await setup();
  assert.deepEqual(service.checkCall({ token: mother.token }), []);
});

test('a resident cannot see a call registered to someone else', async () => {
  const { service, officer, son } = await setup();
  await service.registerCall({ token: officer.token, ...call(MOTHER) });
  assert.deepEqual(service.checkCall({ token: son.token }), []);
});

test('records expire, and can be ended early only by the officer who made them', async () => {
  const { service, clock, officer, mother } = await setup();
  await service.registerCall({ token: officer.token, ...call() });
  clock.pass(15 * 60_000);
  assert.equal(service.checkCall({ token: mother.token }).length, 0);
  const { callId } = await service.registerCall({ token: officer.token, ...call() });
  const bank = await service.staffSignIn({ staffId: 'BK-2001', pin: '234223' });
  await rejects(service.endCall({ token: bank.token, callId }), 'not-found');
  await service.endCall({ token: officer.token, callId });
  assert.equal(service.checkCall({ token: mother.token }).length, 0);
});

test('the device rejects altered, replayed, redirected and self-signed records', async () => {
  const { service, clock, officer, mother } = await setup();
  await service.registerCall({ token: officer.token, ...call() });
  const [signed] = service.checkCall({ token: mother.token });
  const key = await importPublicKey(mother.publicKey);
  const check = async (s, now = clock.t, ref = mother.residentRef) => (await verifyRecord(s, key, { residentRef: ref, now })).code;
  assert.equal(await check({ ...signed, record: { ...signed.record, reason: 'card-query' } }), 'bad-signature');
  assert.equal(await check(signed, clock.t + 16 * 60_000), 'expired');
  assert.equal(await check(signed, clock.t - 5 * 60_000), 'not-yet-valid');
  assert.equal(await check(signed, clock.t, await service.residentRef(STRANGER)), 'wrong-resident');
  const thief = await createKeyPair();
  const forged = await createRecord(thief.privateKey, { ...signed.record, now: clock.t, ttlMs: 60_000 });
  assert.equal(await check(forged), 'bad-signature');
  assert.equal(await check({ record: null, signature: '' }), 'bad-format');
});

test('staff cannot choose their organisation or type a free-text reason', async () => {
  const { service, officer, mother } = await setup();
  await service.registerCall({ token: officer.token, ...call(), org: 'demo-bank', department: 'cards' });
  assert.equal(service.checkCall({ token: mother.token })[0].record.org, 'dubai-police');
  await rejects(service.registerCall({ token: officer.token, ...call(), reason: 'pay now' }), 'bad-input');
  await rejects(service.registerCall({ token: officer.token, ...call(), reason: 'toString' }), 'bad-input');
});

test('only signed-in staff can register a call', async () => {
  const { service, mother } = await setup();
  await rejects(service.registerCall({ token: mother.token, ...call() }), 'signed-out');
  await rejects(service.registerCall({ token: undefined, ...call() }), 'signed-out');
});

test('repeated wrong PINs lock a staff account', async () => {
  const { service, clock } = await setup();
  for (let i = 0; i < 5; i++) await rejects(service.staffSignIn({ staffId: 'DP-1042', pin: '0' }), 'bad-login');
  await rejects(service.staffSignIn({ staffId: 'DP-1042', pin: '481516' }), 'locked');
  clock.pass(6 * 60_000);
  assert.ok((await service.staffSignIn({ staffId: 'DP-1042', pin: '481516' })).token);
});

test('unusual call volume from one account is blocked and logged', async () => {
  const { service, officer } = await setup({ staffCallsPerHour: 3 });
  for (let i = 0; i < 3; i++) await service.registerCall({ token: officer.token, ...call() });
  await rejects(service.registerCall({ token: officer.token, ...call() }), 'too-many-calls');
  assert.equal(service.audit.entries.at(-1).action, 'call-limit-reached');
});

test('the audit log shows tampering', async () => {
  const { service, officer } = await setup();
  await service.registerCall({ token: officer.token, ...call() });
  await service.registerCall({ token: officer.token, ...call() });
  assert.equal(await service.audit.isIntact(), true);
  service.audit.entries[1].actor = 'someone-else';
  assert.equal(await service.audit.isIntact(), false);
});
