import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeyPair } from '../core/crypto.js';
import { createRecord, verifyRecord } from '../core/records.js';
import { normalisePhone } from '../core/service.js';
import { call, code, MIN, MOTHER, publicKeys, setup, STRANGER } from './helpers.js';

test('a registered call is verified on the resident’s phone', async () => {
  const { service, clock, officer, mother } = await setup();
  await officer('registerCall', call());
  const [signed] = await mother('checkCall');
  const { residentRef } = await mother('residentMe');
  assert.equal((await verifyRecord(signed, await publicKeys(service), { residentRef, now: clock.t })).code, 'verified');
  assert.equal(signed.record.org, 'dubai-police');
  assert.ok(!JSON.stringify(signed).includes(MOTHER.slice(4)), 'the phone number is not in the record');
});

test('no registered call means nothing to show, and residents see only their own calls', async () => {
  const { officer, mother, son } = await setup();
  assert.deepEqual(await mother('checkCall'), []);
  await officer('registerCall', call(MOTHER));
  assert.deepEqual(await son('checkCall'), []);
});

test('records expire, and can be ended by the officer or a supervisor', async () => {
  const { clock, officer, supervisor, mother } = await setup();
  await officer('registerCall', call());
  clock.pass(15 * MIN);
  assert.equal((await mother('checkCall')).length, 0);
  for (const who of [officer, supervisor]) {
    const { callId } = await officer('registerCall', call());
    assert.equal((await mother('checkCall')).length, 1);
    await who('endCall', { callId });
    assert.equal((await mother('checkCall')).length, 0);
  }
});

test('the phone rejects altered, replayed, redirected and self-signed records', async () => {
  const { service, clock, officer, mother } = await setup();
  await officer('registerCall', call());
  const [signed] = await mother('checkCall');
  const { residentRef } = await mother('residentMe');
  const keys = await publicKeys(service);
  const check = async (s, now = clock.t, ref = residentRef) => (await verifyRecord(s, keys, { residentRef: ref, now })).code;
  assert.equal(await check({ ...signed, record: { ...signed.record, reason: 'appointment' } }), 'bad-signature');
  assert.equal(await check(signed, clock.t + 16 * MIN), 'expired');
  assert.equal(await check(signed, clock.t - 5 * MIN), 'not-yet-valid');
  assert.equal(await check(signed, clock.t, await service.residentRef(STRANGER)), 'wrong-resident');
  const thief = await createKeyPair();
  const forge = (kid) => createRecord({ kid, privateKey: thief.privateKey }, { ...signed.record, now: clock.t, ttlMs: MIN });
  assert.equal(await check(await forge(signed.record.kid)), 'bad-signature');
  assert.equal(await check(await forge('made-up')), 'unknown-key');
  assert.equal(await check(await forge('constructor')), 'unknown-key');
  assert.equal(await check({ record: null, signature: '' }), 'bad-format');
});

test('officers cannot choose their organisation or type a free-text reason', async () => {
  const { officer, mother } = await setup();
  await officer('registerCall', { ...call(), org: 'demo-bank', department: 'cards' });
  assert.equal((await mother('checkCall'))[0].record.org, 'dubai-police');
  for (const reason of ['pay now', 'toString', 'card-query']) await assert.rejects(officer('registerCall', { ...call(), reason }), code('bad-input'));
});

test('unusual call volume is blocked and logged, also when requests arrive together', async () => {
  const { service, officer } = await setup({ staffCallsPerHour: 3 });
  const results = await Promise.allSettled(Array.from({ length: 8 }, () => officer('registerCall', call())));
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 3);
  assert.ok(service.store.count('audit', { action: 'call-limit-reached' }) >= 1);
});

test('replacing the signing key keeps earlier calls valid for a short time', async () => {
  const { service, clock, officer, mother } = await setup();
  await officer('registerCall', call());
  await service.keyring.rotate();
  await officer('registerCall', call());
  const { residentRef } = await mother('residentMe'), keys = await publicKeys(service);
  const found = await mother('checkCall');
  assert.equal(new Set(found.map((f) => f.record.kid)).size, 2);
  for (const f of found) assert.equal((await verifyRecord(f, keys, { residentRef, now: clock.t })).ok, true);
  clock.pass(31 * MIN);
  assert.equal(service.info().keys.length, 1);
});

test('the overview shows how many calls residents checked', async () => {
  const { clock, officer, supervisor, mother } = await setup();
  await officer('registerCall', call());
  clock.pass(12_000);
  await mother('checkCall');
  await officer('registerCall', call(STRANGER));
  const { day, active } = await supervisor('overview');
  assert.deepEqual([active, day.calls, day.checked, day.medianSeconds], [2, 2, 1, 12]);
});

test('phone numbers are accepted in the forms people use', () => {
  for (const n of ['050 000 0042', '+971 50 000 0042', '00971500000042', '971500000042']) assert.equal(normalisePhone(n), MOTHER);
  for (const n of ['', '12', 'abc', '+0123456789', null]) assert.throws(() => normalisePhone(n), code('bad-phone'));
});
