// Runs the attacks Sidq is meant to stop and writes docs/RESULTS.md.
// These are security tests of the protocol. They say nothing about how people
// behave under pressure: that needs the volunteer study described in the README.

import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { cpus } from 'node:os';
import { createKeyPair, importPublicKey } from '../core/crypto.js';
import { createRecord, verifyRecord } from '../core/records.js';
import { call, fakePasskey, setup, SON } from '../test/helpers.js';

const { service, clock, officer, mother, son } = await setup({ staffCallsPerHour: 1e6 });
const key = await importPublicKey(mother.publicKey);
const see = (signed, now = clock.t) => verifyRecord(signed, key, { residentRef: mother.residentRef, now });

const rows = [];
const attack = (name, stopped, why) => rows.push({ name, stopped, why });

attack('Clone the officer’s voice or face, with no record', service.checkCall({ token: mother.token }).length === 0, 'No record exists');
await service.registerCall({ token: officer.token, ...call(SON) });
attack('Call while a real call to someone else is active', service.checkCall({ token: mother.token }).length === 0, 'Record belongs to another resident');
const [other] = service.checkCall({ token: son.token });
attack('Redirect another resident’s record', !(await see(other)).ok, (await see(other)).code);

await service.registerCall({ token: officer.token, ...call() });
const [real] = service.checkCall({ token: mother.token });
const genuineOk = (await see(real)).ok;
attack('Replay a record after it expired', !(await see(real, clock.t + 15 * 60_000)).ok, (await see(real, clock.t + 15 * 60_000)).code);
const longer = { ...real, record: { ...real.record, expiresAt: real.record.expiresAt + 1e9 } };
attack('Extend the expiry time', !(await see(longer)).ok, (await see(longer)).code);
const thief = await createKeyPair();
const forged = await createRecord(thief.privateKey, { ...real.record, now: clock.t, ttlMs: 60_000 });
attack('Sign a perfect copy with the scammer’s own key', !(await see(forged)).ok, (await see(forged)).code);

const device = await fakePasskey();
await service.enrolDevice({ token: son.token, ...device });
const [{ linkId }] = service.relatives({ token: mother.token });
const ask = async (amount) => {
  const { requestId } = await service.askRelative({ token: mother.token, linkId, amount });
  return service.pendingRequests({ token: son.token }).requests.find((r) => r.id === requestId);
};
const small = await ask(100);
const large = await ask(50_000);
const blocked = async (requestId, proof) => {
  try { await service.answerRequest({ token: son.token, requestId, approve: true, proof }); return false; } catch { return true; }
};
attack('Reuse a relative’s AED 100 approval for AED 50,000', await blocked(large.id, await device.approve(small.challenge)), 'bad-proof');
attack('Collect the approval on a look-alike website', await blocked(large.id, await device.approve(large.challenge, { origin: 'https://sidq.example' })), 'bad-proof');

// Change one random character of a genuine record or its signature, many times.
const N = 20_000;
const text = JSON.stringify(real);
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
let accepted = 0, tried = 0;
while (tried < N) {
  const at = Math.floor(Math.random() * text.length);
  const c = letters[Math.floor(Math.random() * letters.length)];
  if (text[at] === c) continue;
  tried++;
  let changed;
  try { changed = JSON.parse(text.slice(0, at) + c + text.slice(at + 1)); } catch { continue; }
  if ((await see(changed)).ok) accepted++;
}
attack(`Change one random character (${N.toLocaleString('en')} attempts)`, accepted === 0, `${accepted} accepted`);

const times = [];
for (let i = 0; i < 2000; i++) {
  const t = performance.now();
  await see(service.checkCall({ token: mother.token })[0]);
  times.push(performance.now() - t);
}
times.sort((a, b) => a - b);

const md = `# Results

Written by \`npm run evaluate\`. Run it yourself to reproduce this table.

| Attack | Stopped | Why |
|---|---|---|
${rows.map((r) => `| ${r.name} | ${r.stopped ? 'Yes' : '**NO**'} | ${r.why} |`).join('\n')}

- Genuine registered call accepted: ${genuineOk ? 'yes' : '**no**'}
- Lookup and signature check: median ${times[1000].toFixed(2)} ms, 99th percentile ${times[1980].toFixed(2)} ms (Node ${process.versions.node}, ${cpus().length} CPU cores, no network delay)

## What these results do not show

- They test the protocol, not people. Whether a frightened person remembers to check is still unknown.
- They are not a deepfake detection score. Sidq never analyses audio or video.
- They do not cover a dishonest officer, a stolen signing key, or malware on the resident’s phone. See [THREAT_MODEL.md](THREAT_MODEL.md).
`;
await writeFile(new URL('../docs/RESULTS.md', import.meta.url), md);
console.log(md);
if (!genuineOk || rows.some((r) => !r.stopped)) process.exitCode = 1;
