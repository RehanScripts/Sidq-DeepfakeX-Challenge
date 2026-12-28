// Runs the attacks Sidq is meant to stop against a real database, and writes docs/RESULTS.md.
// These are security tests of the protocol. They say nothing about how people
// behave under pressure: that needs the study described in docs/PILOT.md.

import { writeFile } from 'node:fs/promises';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { cpus } from 'node:os';
import { createKeyPair } from '../core/crypto.js';
import { createRecord, verifyRecord } from '../core/records.js';
import { SqliteStore } from '../server/sqlite-store.js';
import { call, fakePasskey, publicKeys, setup, SON } from '../test/helpers.js';

const dir = mkdtempSync(join(tmpdir(), 'sidq-'));
const { service, clock, officer, mother, son, store } = await setup({ staffCallsPerHour: 1e9, checksPerMinute: 1e9 }, new SqliteStore(join(dir, 'test.db')));
const keys = await publicKeys(service), { residentRef } = await mother('residentMe');
const see = (signed, now = clock.t) => verifyRecord(signed, keys, { residentRef, now });

const rows = [];
const attack = (name, stopped, why) => rows.push({ name, stopped, why });
const refused = async (work) => { try { await work(); return null; } catch (e) { return e.code; } };

attack('Clone the officer’s voice or face, with no record', (await mother('checkCall')).length === 0, 'No record exists');
await officer('registerCall', call(SON));
attack('Call while a real call to someone else is active', (await mother('checkCall')).length === 0, 'Record belongs to another resident');
const [other] = await son('checkCall');
attack('Redirect another resident’s record', !(await see(other)).ok, (await see(other)).code);
await officer('registerCall', call());
const [real] = await mother('checkCall');
const genuineOk = (await see(real)).ok;
const late = await see(real, clock.t + 15 * 60_000);
attack('Replay a record after it expired', !late.ok, late.code);
const longer = await see({ ...real, record: { ...real.record, expiresAt: real.record.expiresAt + 1e9 } });
attack('Extend the expiry time', !longer.ok, longer.code);
const { privateKey } = await createKeyPair();
const forged = await see(await createRecord({ kid: real.record.kid, privateKey }, { ...real.record, now: clock.t, ttlMs: 60_000 }));
attack('Sign a perfect copy with the scammer’s own key', !forged.ok, forged.code);

const device = await fakePasskey();
await son('enrolDevice', device);
const [{ linkId }] = await mother('relatives');
const ask = async (amount) => { const { requestId } = await mother('askRelative', { linkId, amount }); return (await son('pendingRequests')).requests.find((r) => r.id === requestId); };
const small = await ask(100), large = await ask(50_000);
const approve = (proof) => refused(() => son('answerRequest', { requestId: large.id, approve: true, proof }));
let why = await approve(await device.approve(small.challenge));
attack('Reuse a relative’s AED 100 approval for AED 50,000', Boolean(why), why);
why = await approve(await device.approve(large.challenge, { origin: 'https://sidq.example' }));
attack('Collect the approval on a look-alike website', Boolean(why), why);
why = await refused(() => mother('registerCall', call()));
attack('Register a call from a resident’s account', Boolean(why), why);
why = await refused(() => service.registerCallFromSystem('sidq_guess', call()));
attack('Register a call with a guessed phone-system key', Boolean(why), why);

// Change one random character of a genuine record or its signature, many times.
const N = 20_000, text = JSON.stringify(real);
const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
let accepted = 0, tried = 0;
while (tried < N) {
  const at = Math.floor(Math.random() * text.length), c = letters[Math.floor(Math.random() * letters.length)];
  if (text[at] === c) continue;
  tried++;
  let changed;
  try { changed = JSON.parse(text.slice(0, at) + c + text.slice(at + 1)); } catch { continue; }
  if ((await see(changed)).ok) accepted++;
}
attack(`Change one random character (${N.toLocaleString('en')} attempts)`, accepted === 0, `${accepted} accepted`);

const time = async (count, work) => {
  const times = [];
  for (let i = 0; i < count; i++) { const t = performance.now(); await work(i); times.push(performance.now() - t); }
  times.sort((a, b) => a - b);
  return `median ${times[Math.floor(count / 2)].toFixed(1)} ms, 99th percentile ${times[Math.floor(count * 0.99)].toFixed(1)} ms`;
};
const registering = await time(5000, (i) => officer('registerCall', call(`+9715${String(10_000_000 + i)}`)));
const checking = await time(2000, async () => see((await mother('checkCall'))[0]));
const audit = await service.audit.check();
store.close();
rmSync(dir, { recursive: true, force: true });

const md = `# Results

Written by \`npm run evaluate\`. Run it yourself to reproduce this table.

| Attack | Stopped | Why |
|---|---|---|
${rows.map((r) => `| ${r.name} | ${r.stopped ? 'Yes' : '**NO**'} | ${r.why} |`).join('\n')}

- Genuine registered call accepted: ${genuineOk ? 'yes' : '**no**'}
- Registering a call: ${registering}
- Checking a call, with over 5,000 calls in the database: ${checking}
- Audit log after ${audit.entries.toLocaleString('en')} entries: ${audit.intact ? 'intact' : '**changed**'}

Timings were taken on Node ${process.versions.node} with ${cpus().length} CPU cores and a database on disk. They leave out network delay. This is not a load test with many users at once.

## What these results do not show

- They test the protocol, not people. Whether a frightened person remembers to check is still unknown.
- They are not a deepfake detection score. Sidq never analyses audio or video.
- They do not cover a dishonest officer, a stolen signing key, or malware on the resident’s phone. See [THREAT_MODEL.md](THREAT_MODEL.md).
- They do not replace an independent security test.
`;
await writeFile(new URL('../docs/RESULTS.md', import.meta.url), md);
console.log(md);
if (!genuineOk || !audit.intact || rows.some((r) => !r.stopped)) process.exitCode = 1;
