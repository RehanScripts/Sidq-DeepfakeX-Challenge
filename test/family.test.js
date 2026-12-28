import test from 'node:test';
import assert from 'node:assert/strict';
import { fakePasskey, setup } from './helpers.js';

const rejects = (promise, code) => assert.rejects(promise, (e) => e.code === code);

async function asked(amount = 10_000) {
  const s = await setup();
  const device = await fakePasskey();
  await s.service.enrolDevice({ token: s.son.token, ...device });
  const [{ linkId }] = s.service.relatives({ token: s.mother.token });
  const { requestId } = await s.service.askRelative({ token: s.mother.token, linkId, amount });
  const { requests: [request] } = s.service.pendingRequests({ token: s.son.token });
  return { ...s, device, linkId, requestId, request,
    status: () => s.service.requestStatus({ token: s.mother.token, requestId }).status };
}

test('the son sees the amount and approves with his passkey', async () => {
  const a = await asked();
  assert.equal(a.request.amount, 10_000);
  await a.service.answerRequest({ token: a.son.token, requestId: a.requestId, approve: true, proof: await a.device.approve(a.request.challenge) });
  assert.equal(a.status(), 'approved');
});

test('saying no needs no fingerprint', async () => {
  const a = await asked();
  await a.service.answerRequest({ token: a.son.token, requestId: a.requestId, approve: false });
  assert.equal(a.status(), 'denied');
});

test('no answer is never treated as a yes', async () => {
  const a = await asked();
  a.clock.pass(2 * 60_000);
  assert.equal(a.status(), 'no-answer');
  const proof = await a.device.approve(a.request.challenge);
  await rejects(a.service.answerRequest({ token: a.son.token, requestId: a.requestId, approve: true, proof }), 'closed');
});

test('an approval for one amount cannot be reused for another', async () => {
  const a = await asked(100);
  const proof = await a.device.approve(a.request.challenge);
  const { requestId } = await a.service.askRelative({ token: a.mother.token, linkId: a.linkId, amount: 50_000 });
  await rejects(a.service.answerRequest({ token: a.son.token, requestId, approve: true, proof }), 'bad-proof');
});

test('passkey proofs from a fake site, or without a fingerprint check, are rejected', async () => {
  const a = await asked();
  for (const bad of [{ origin: 'https://evil.example' }, { rpId: 'evil.example' }, { flags: 0x01 }, { type: 'webauthn.create' }]) {
    const proof = await a.device.approve(a.request.challenge, bad);
    await rejects(a.service.answerRequest({ token: a.son.token, requestId: a.requestId, approve: true, proof }), 'bad-proof');
  }
  await rejects(a.service.answerRequest({ token: a.son.token, requestId: a.requestId, approve: true }), 'no-device');
});

test('the mother cannot answer her own request, and a stranger cannot read it', async () => {
  const a = await asked();
  await rejects(a.service.answerRequest({ token: a.mother.token, requestId: a.requestId, approve: false }), 'not-found');
  assert.throws(() => a.service.requestStatus({ token: a.son.token, requestId: a.requestId }), (e) => e.code === 'not-found');
});

test('a newly added device must wait a day before it can approve', async () => {
  const a = await asked();
  const thief = { ...(await fakePasskey()), credentialId: 'cred-2' };
  await a.service.enrolDevice({ token: a.son.token, ...thief });
  const proof = { ...(await thief.approve(a.request.challenge)), credentialId: 'cred-2' };
  await rejects(a.service.answerRequest({ token: a.son.token, requestId: a.requestId, approve: true, proof }), 'no-device');
});
