import test from 'node:test';
import assert from 'node:assert/strict';
import { code, fakePasskey, MIN, setup, STRANGER } from './helpers.js';

const HOUR = 60 * MIN;

async function asked(amount = 10_000) {
  const s = await setup(), device = await fakePasskey();
  await s.son('enrolDevice', device);
  const [{ linkId }] = await s.mother('relatives');
  const { requestId } = await s.mother('askRelative', { linkId, amount });
  const { requests: [request] } = await s.son('pendingRequests');
  return { ...s, device, linkId, requestId, request, status: async () => (await s.mother('requestStatus', { requestId })).status };
}

test('the son sees the amount and approves with his passkey', async () => {
  const a = await asked();
  assert.equal(a.request.amount, 10_000);
  await a.son('answerRequest', { requestId: a.requestId, approve: true, proof: await a.device.approve(a.request.challenge) });
  assert.equal(await a.status(), 'approved');
});

test('saying no needs no fingerprint, and silence is never a yes', async () => {
  const a = await asked();
  await a.son('answerRequest', { requestId: a.requestId, approve: false });
  assert.equal(await a.status(), 'denied');
  const b = await asked();
  b.clock.pass(2 * MIN);
  assert.equal(await b.status(), 'no-answer');
  await assert.rejects(b.son('answerRequest', { requestId: b.requestId, approve: true, proof: await b.device.approve(b.request.challenge) }), code('closed'));
});

test('an approval for one amount cannot be reused for another', async () => {
  const a = await asked(100);
  const proof = await a.device.approve(a.request.challenge);
  const { requestId } = await a.mother('askRelative', { linkId: a.linkId, amount: 50_000 });
  await assert.rejects(a.son('answerRequest', { requestId, approve: true, proof }), code('bad-proof'));
});

test('proofs from a fake site or without a fingerprint are rejected', async () => {
  const a = await asked();
  for (const bad of [{ origin: 'https://evil.example' }, { rpId: 'evil.example' }, { flags: 0x01 }, { type: 'webauthn.create' }]) {
    await assert.rejects(a.son('answerRequest', { requestId: a.requestId, approve: true, proof: await a.device.approve(a.request.challenge, bad) }), code('bad-proof'));
  }
  await assert.rejects(a.son('answerRequest', { requestId: a.requestId, approve: true }), code('no-device'));
  await assert.rejects(a.mother('answerRequest', { requestId: a.requestId, approve: false }), code('not-found'));
});

test('a newly added phone waits a day, and the only phone cannot be removed first', async () => {
  const a = await asked(), thief = await fakePasskey('credential-2');
  await a.son('enrolDevice', thief);
  await assert.rejects(a.son('answerRequest', { requestId: a.requestId, approve: true, proof: await thief.approve(a.request.challenge) }), code('no-device'));
  await assert.rejects(a.son('removeDevice', { credentialId: 'credential-1' }), code('last-device'));
  await assert.rejects(a.mother('removeDevice', { credentialId: 'credential-1' }), code('not-found'));
});

test('relatives are linked with a code that works once and expires', async () => {
  const { clock, mother, as } = await setup();
  const cousin = await as('demoResidentSignIn', { phone: STRANGER });
  const { code: first } = await mother('createFamilyCode');
  await assert.rejects(mother('useFamilyCode', { code: first }), code('bad-code'));
  await cousin('useFamilyCode', { code: ` ${first.toLowerCase()} ` });
  assert.deepEqual((await cousin('relatives')).map((r) => r.name), ['Mariam']);
  await assert.rejects(cousin('useFamilyCode', { code: first }), code('bad-code'));
  const { code: second } = await mother('createFamilyCode');
  clock.pass(16 * MIN);
  await assert.rejects(cousin('useFamilyCode', { code: second }), code('bad-code'));
  await cousin('removeRelative', { linkId: (await cousin('relatives'))[0].linkId });
  assert.equal((await mother('relatives')).length, 1);
});

test('family codes cannot be guessed quickly', async () => {
  const { mother } = await setup();
  for (let i = 0; i < 10; i++) await assert.rejects(mother('useFamilyCode', { code: 'AAAA-AAAA' }), code('bad-code'));
  await assert.rejects(mother('useFamilyCode', { code: 'AAAA-AAAA' }), code('slow-down'));
});

const report = { claimedOrg: 'dubai-police', channel: 'phone', consent: true };
async function reportFrom(s, count, offset = 0) {
  for (let i = 0; i < count; i++) {
    const { token } = await s.service.openResidentSession({ phone: `+9715000001${String(i + offset).padStart(2, '0')}`, name: 'Test' });
    await s.service.handle('reportFailedCheck', report, token);
  }
}

test('one person cannot raise an alert, and nothing is reported without consent', async () => {
  const s = await setup({ autoPublishAlerts: false });
  for (let i = 0; i < 50; i++) await s.mother('reportFailedCheck', report);
  assert.deepEqual(await s.supervisor('alerts'), []);
  await assert.rejects(s.mother('reportFailedCheck', { ...report, consent: undefined }), code('no-consent'));
});

test('the public sees an alert only after a supervisor publishes it', async () => {
  const s = await setup({ autoPublishAlerts: false, alertMs: 6 * HOUR });
  await reportFrom(s, 5);
  const [{ id, state, residents }] = await s.supervisor('alerts');
  assert.deepEqual([state, residents], ['suggested', 5]);
  assert.deepEqual(await s.mother('warnings'), []);
  await s.supervisor('decideAlert', { id, decision: 'publish' });
  assert.equal((await s.mother('warnings'))[0].org, 'dubai-police');
  await assert.rejects(s.supervisor('decideAlert', { id, decision: 'dismiss' }), code('closed'));
  s.clock.pass(6 * HOUR);
  assert.deepEqual(await s.mother('warnings'), []);
});

test('a dismissed alert comes back only after enough new reports', async () => {
  const s = await setup({ autoPublishAlerts: false });
  await reportFrom(s, 5);
  await s.supervisor('decideAlert', { id: (await s.supervisor('alerts'))[0].id, decision: 'dismiss' });
  s.clock.pass(1000);
  await reportFrom(s, 4, 20);
  assert.equal((await s.supervisor('alerts')).length, 1);
  await reportFrom(s, 1, 30);
  assert.equal((await s.supervisor('alerts')).length, 2);
});

test('residents can delete everything about themselves', async () => {
  const a = await asked();
  const { residentRef } = await a.son('residentMe');
  await a.son('deleteMyData');
  await assert.rejects(a.son('residentMe'), code('signed-out'));
  for (const [table, column] of [['devices', 'residentRef'], ['residents', 'id'], ['requests', 'toRef'], ['links', 'personB'], ['sessions', 'subject']]) assert.equal(a.store.count(table, { [column]: residentRef }), 0, table);
});

test('old data is deleted on schedule', async () => {
  const s = await setup();
  await s.officer('registerCall', { phone: STRANGER, reason: 'appointment', channel: 'phone' });
  await s.mother('checkCall');
  await s.mother('reportFailedCheck', report);
  s.clock.pass(91 * 24 * HOUR);
  s.service.cleanUp();
  for (const table of ['calls', 'checks', 'reports', 'sessions']) assert.equal(s.store.count(table), 0, table);
  assert.ok(s.store.count('audit') > 0, 'the audit log is kept');
});
