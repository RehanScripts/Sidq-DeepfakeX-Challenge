import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MemoryStore } from '../core/store.js';
import { SqliteStore } from '../server/sqlite-store.js';
import { verifyRecord } from '../core/records.js';
import { fakePasskey, publicKeys, setup, setupProduction } from './helpers.js';

const folder = (t) => { const dir = mkdtempSync(join(tmpdir(), 'sidq-')); t.after(() => rmSync(dir, { recursive: true, force: true })); return dir; };

test('the database and the in-memory store behave the same', () => {
  for (const store of [new MemoryStore(), new SqliteStore(':memory:')]) {
    for (const [id, at] of [['a', 3], ['b', 1], ['c', 2]]) store.insert('reports', { id, org: 'x', at });
    assert.deepEqual(store.list('reports', {}, { by: 'at', desc: true, limit: 2 }).map((r) => r.id), ['a', 'c']);
    assert.deepEqual(store.list('reports', { at: { gt: 1 } }, { by: 'at' }).map((r) => r.id), ['c', 'a']);
    assert.equal(store.count('reports', { id: { in: ['a', 'z'] } }), 1);
    assert.equal(store.count('reports', { channel: null }), 3);
    assert.throws(() => store.insert('reports', { id: 'a' }));
    store.update('reports', 'a', { org: "y'; DROP TABLE reports; --" });
    assert.equal(store.get('reports', 'a').org, "y'; DROP TABLE reports; --");
    store.remove('reports', { at: { lt: 3 } });
    assert.equal(store.count('reports'), 1);
    assert.equal(store.get('reports', 'none'), undefined);
    store.close();
  }
});

test('everything survives a restart, and the file holds no phone numbers or usable secrets', async (t) => {
  const file = join(folder(t), 'sidq.db'), device = await fakePasskey();
  const first = await setupProduction(new SqliteStore(file));
  const { setupCode } = await first.service.createStaff({ id: 'DP-1', name: 'Officer', org: 'dubai-police', department: 'traffic', role: 'officer' }, 'operator');
  const { token: officer } = await first.service.handle('staffEnrol', { staffId: 'DP-1', setupCode, passkey: device });
  await first.service.handle('registerCall', { phone: '+971500000042', reason: 'appointment', channel: 'phone' }, officer);
  const { token: resident } = await first.service.openResidentSession({ phone: '+971500000042', name: 'Mariam' });
  first.store.close();

  const raw = readFileSync(file).toString('latin1');
  for (const secret of ['500000042', officer, resident, setupCode.replaceAll('-', '')]) assert.ok(!raw.includes(secret), 'found a secret in the database file');

  const second = await setupProduction(new SqliteStore(file));
  const [signed] = await second.service.handle('checkCall', {}, resident);
  const { residentRef } = await second.service.handle('residentMe', {}, resident);
  assert.equal((await verifyRecord(signed, await publicKeys(second.service), { residentRef, now: second.clock.t })).ok, true);
  assert.equal((await second.service.audit.check()).intact, true);
  second.store.close();

  const wrongKey = new SqliteStore(file);
  await assert.rejects(setupProduction(wrongKey, new Uint8Array(32).fill(8)), 'the wrong master key must not open the database');
  wrongKey.close();
});

test('the main rules also hold on the real database', async () => {
  const s = await setup({ autoPublishAlerts: false }, new SqliteStore(':memory:'));
  await s.officer('registerCall', { phone: '+971500000042', reason: 'appointment', channel: 'phone' });
  assert.equal((await s.mother('checkCall')).length, 1);
  await s.son('enrolDevice', await fakePasskey());
  await s.mother('askRelative', { linkId: (await s.mother('relatives'))[0].linkId, amount: 5 });
  assert.equal((await s.son('pendingRequests')).requests.length, 1);
  assert.equal((await s.supervisor('overview')).day.calls, 1);
  assert.ok((await s.admin('auditTrail')).entries.length > 0);
  s.service.cleanUp();
});

test('a backup is a complete copy', async (t) => {
  const dir = folder(t), copy = join(dir, 'copy.db');
  const { store } = await setupProduction(new SqliteStore(join(dir, 'sidq.db')));
  store.backup(copy);
  assert.ok(existsSync(copy));
  const opened = await setupProduction(new SqliteStore(copy));
  assert.deepEqual(opened.service.info().keys.length, 1);
  opened.store.close();
  store.close();
});
