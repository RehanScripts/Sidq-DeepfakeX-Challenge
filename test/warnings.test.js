import test from 'node:test';
import assert from 'node:assert/strict';
import { setup } from './helpers.js';

const report = { claimedOrg: 'dubai-police', channel: 'phone', consent: true };

test('one person cannot raise an alert, however often they report', async () => {
  const { service, mother } = await setup();
  for (let i = 0; i < 50; i++) service.reportFailedCheck({ token: mother.token, ...report });
  assert.deepEqual(service.warnings(), []);
});

test('five different residents raise an alert, and it clears after an hour', async () => {
  const { service, clock, officer } = await setup();
  for (let i = 0; i < 5; i++) {
    const phone = `+97150000010${i}`;
    await service.addResident({ phone, name: 'Test' });
    const { token } = await service.residentSignIn({ phone });
    service.reportFailedCheck({ token, ...report });
  }
  assert.deepEqual(service.warnings(), [{ org: 'dubai-police', residents: 5 }]);
  assert.equal(service.dashboard({ token: officer.token }).buckets.at(-1).count, 5);
  clock.pass(60 * 60_000);
  assert.deepEqual(service.warnings(), []);
});

test('nothing is reported without consent', async () => {
  const { service, mother } = await setup();
  assert.throws(() => service.reportFailedCheck({ token: mother.token, ...report, consent: undefined }), (e) => e.code === 'no-consent');
});
