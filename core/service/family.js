// Residents: their account, their approved phones, and checking a relative.

import { hashObject, hashText, randomId } from '../crypto.js';
import { cleanCode, cleanName, fail, shortCode } from './shared.js';

export const familyMethods = {
  // ---- Account ----

  // Called only after an identity provider has confirmed who the person is.
  async openResidentSession({ phone, name }) {
    const ref = await this.residentRef(phone);
    if (!this.store.get('residents', ref)) this.store.insert('residents', { id: ref, name: cleanName(name), createdAt: this.now() });
    return { token: await this.openSession('resident', ref) };
  },

  async demoResidentSignIn({ phone }) {
    const resident = this.store.get('residents', await this.residentRef(phone)) ?? fail('unknown-resident', 'This demo number is not registered.', 404);
    return { token: await this.openSession('resident', resident.id) };
  },

  residentMe(me) {
    const { name } = this.store.get('residents', me.ref) ?? fail('signed-out', 'Please sign in again.', 401);
    return { name, residentRef: me.ref, keys: this.info().keys };
  },

  residentSignOut(me) { this.store.remove('sessions', { id: me.sessionId }); return { signedOut: true }; },

  async deleteMyData(me) {
    for (const [table, column] of [['devices', 'residentRef'], ['reports', 'residentRef'], ['linkCodes', 'residentRef'], ['links', 'personA'],
      ['links', 'personB'], ['requests', 'fromRef'], ['requests', 'toRef'], ['sessions', 'subject'], ['residents', 'id']]) {
      this.store.remove(table, { [column]: me.ref });
    }
    await this.audit.add('resident', 'resident-data-deleted');
    return { deleted: true };
  },

  // ---- Relatives ----

  linksOf(ref) {
    return [...this.store.list('links', { personA: ref }), ...this.store.list('links', { personB: ref })]
      .map((l) => (l.personA === ref ? { id: l.id, other: l.personB, name: l.nameB } : { id: l.id, other: l.personA, name: l.nameA }));
  },

  relatives(me) {
    return this.linksOf(me.ref).map((l) => ({ linkId: l.id, name: l.name, ready: this.activeDevices(l.other).length > 0 }));
  },

  // Linking needs both people: one makes a code, the other types it in.
  async createFamilyCode(me) {
    const code = shortCode(8);
    this.store.remove('linkCodes', { residentRef: me.ref });
    this.store.insert('linkCodes', { id: await hashText(cleanCode(code)), residentRef: me.ref, until: this.now() + this.config.familyCodeMs });
    return { code, validUntil: this.now() + this.config.familyCodeMs };
  },

  async useFamilyCode(me, { code }) {
    this.codeTries ??= new Map();
    const now = this.now();
    const tries = (this.codeTries.get(me.ref) ?? []).filter((t) => t > now - 3_600_000);
    if (tries.length >= 10) fail('slow-down', 'Too many attempts. Try again in an hour.', 429);
    const found = this.store.get('linkCodes', await hashText(cleanCode(code)));
    if (!found || found.until <= now || found.residentRef === me.ref) {
      this.codeTries.set(me.ref, [...tries, now]);
      fail('bad-code', 'This code is wrong or has expired.', 404);
    }
    this.store.remove('linkCodes', { id: found.id });
    if (!this.linksOf(me.ref).some((l) => l.other === found.residentRef)) this.link(found.residentRef, me.ref);
    return { linked: true };
  },

  link(refA, refB) {
    const name = (ref) => this.store.get('residents', ref).name;
    this.store.insert('links', { id: randomId(8), personA: refA, personB: refB, nameA: name(refA), nameB: name(refB), createdAt: this.now() });
  },

  removeRelative(me, { linkId }) {
    if (!this.linksOf(me.ref).some((l) => l.id === linkId)) fail('not-found', 'Relative not found.', 404);
    this.store.remove('links', { id: linkId });
    return { removed: true };
  },

  // ---- Approved phones ----

  activeDevices(ref) { return this.store.list('devices', { residentRef: ref }).filter((d) => d.activeFrom <= this.now()); },

  async enrolDevice(me, device) {
    await this.checkDevice(device);
    if (this.store.get('devices', device.credentialId)) fail('exists', 'This passkey is already in use.', 409);
    // The first phone works at once. Later ones wait, so a thief cannot add a phone and approve straight away.
    const activeFrom = this.now() + (this.store.count('devices', { residentRef: me.ref }) ? this.config.newDeviceWaitMs : 0);
    this.store.insert('devices', { id: device.credentialId, residentRef: me.ref, type: device.type, publicKey: device.publicKey, createdAt: this.now(), activeFrom });
    await this.audit.add('resident', 'device-added');
    return { activeFrom };
  },

  // Removing the only phone does not reset the waiting period.
  async removeDevice(me, { credentialId }) {
    const device = this.store.get('devices', String(credentialId ?? ''));
    if (device?.residentRef !== me.ref) fail('not-found', 'Phone not found.', 404);
    if (this.activeDevices(me.ref).length <= 1) fail('last-device', 'Add another phone first, or delete your account.', 409);
    this.store.remove('devices', { id: device.id });
    await this.audit.add('resident', 'device-removed');
    return { removed: true };
  },

  // ---- "Is it really you?" ----

  async askRelative(me, { linkId, amount }) {
    const link = this.linksOf(me.ref).find((l) => l.id === linkId) ?? fail('not-found', 'Relative not found.', 404);
    const value = Number(amount), now = this.now();
    if (!Number.isInteger(value) || value < 1 || value > 10_000_000) fail('bad-input', 'Enter the amount in whole dirhams.');
    if (this.store.count('requests', { fromRef: me.ref, createdAt: { gt: now - 3_600_000 } }) >= this.config.familyPerHour) fail('slow-down', 'Too many requests. Try again later.', 429);
    const details = { id: randomId(), from: me.ref, to: link.other, amount: value, currency: 'AED', createdAt: now, expiresAt: now + this.config.familyTtlMs };
    this.store.insert('requests', { id: details.id, details: JSON.stringify(details), linkId, fromRef: me.ref, toRef: link.other,
      status: 'waiting', challenge: await hashObject(details), createdAt: now, expiresAt: details.expiresAt });
    return { requestId: details.id, expiresAt: details.expiresAt };
  },

  stateOf(r) { return r.status === 'waiting' && r.expiresAt <= this.now() ? 'no-answer' : r.status; },

  requestStatus(me, { requestId }) {
    const r = this.store.get('requests', String(requestId ?? ''));
    if (r?.fromRef !== me.ref) fail('not-found', 'Request not found.', 404);
    return { status: this.stateOf(r), amount: JSON.parse(r.details).amount, method: r.method, expiresAt: r.expiresAt };
  },

  pendingRequests(me) {
    const names = new Map(this.linksOf(me.ref).map((l) => [l.id, l.name]));
    return {
      devices: this.store.list('devices', { residentRef: me.ref }).map((d) => ({ type: d.type, credentialId: d.id, activeFrom: d.activeFrom })),
      requests: this.store.list('requests', { toRef: me.ref, status: 'waiting', expiresAt: { gt: this.now() } }, { by: 'createdAt' })
        .filter((r) => names.has(r.linkId))
        .map((r) => ({ id: r.id, from: names.get(r.linkId), amount: JSON.parse(r.details).amount, expiresAt: r.expiresAt, challenge: r.challenge })),
    };
  },

  async answerRequest(me, { requestId, approve, proof }) {
    const read = () => this.store.get('requests', String(requestId ?? ''));
    const r = read();
    if (r?.toRef !== me.ref) fail('not-found', 'Request not found.', 404);
    if (this.stateOf(r) !== 'waiting') fail('closed', 'This request is already closed.', 409);
    if (approve !== true) {
      this.store.update('requests', r.id, { status: 'denied' }); // Saying no is always easy: it needs no fingerprint.
    } else {
      const device = this.activeDevices(me.ref).find((d) => d.id === proof?.credentialId)
        ?? fail('no-device', 'This phone is not set up, or is still in its waiting period.', 403);
      if (!(await this.checkProof(device, proof, r.challenge))) fail('bad-proof', 'The approval could not be checked.', 403);
      if (this.stateOf(read()) !== 'waiting') fail('closed', 'This request is already closed.', 409);
      this.store.update('requests', r.id, { status: 'approved', method: device.type });
    }
    const { status } = read();
    await this.audit.add('resident', `family-${status}`);
    return { status };
  },
};
