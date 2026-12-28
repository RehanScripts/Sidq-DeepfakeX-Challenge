// All of Sidq's rules live here. The Node server exposes this class over HTTP.
// The GitHub Pages demo runs the very same class inside the browser.

import {
  createHmacKey, createKeyPair, exportPublicKey, hashObject, hashPin, hmac, importPublicKey,
  randomId, sameText, verifyObject,
} from './crypto.js';
import { createRecord } from './records.js';
import { verifyPasskey } from './passkey.js';
import { AuditLog } from './audit.js';
import { CHANNELS, ORGS, REASONS } from './catalog.js';

const MIN = 60_000;
export const DEFAULTS = {
  recordTtlMs: 15 * MIN,           // how long a registered call stays valid
  purgeAfterMs: 60 * MIN,          // expired records are deleted after this
  sessionTtlMs: 8 * 60 * MIN,
  staffCallsPerHour: 40,           // more than this is blocked and logged
  loginAttempts: 5, loginLockMs: 5 * MIN,
  familyTtlMs: 2 * MIN,            // a relative has two minutes to answer
  newDeviceWaitMs: 24 * 60 * MIN,  // a replacement device cannot approve at once
  warnWindowMs: 60 * MIN,
  warnThreshold: 5,                // different residents within the window
  reportKeepMs: 24 * 60 * MIN,
};

export class SidqError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const fail = (code, message, status) => { throw new SidqError(code, message, status); };

export const normalisePhone = (value) => {
  const phone = String(value ?? '').replace(/[\s()-]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(phone) ? phone : fail('bad-phone', 'Enter the number with its country code.');
};
const maskPhone = (phone) => `${phone.slice(0, 5)}•••••${phone.slice(-2)}`;
const has = (object, key) => typeof key === 'string' && Object.hasOwn(object, key);

export class SidqService {
  // Methods that may be called from outside.
  static PUBLIC = ['info', 'staffSignIn', 'residentSignIn', 'registerCall', 'endCall', 'myCalls', 'checkCall',
    'reportFailedCheck', 'warnings', 'dashboard', 'relatives', 'enrolDevice', 'askRelative', 'requestStatus',
    'pendingRequests', 'answerRequest', 'seedDemoReports'];

  static async create({ config = {}, now = Date.now, origin, rpId, demo = false } = {}) {
    const s = new SidqService();
    s.config = { ...DEFAULTS, ...config };
    s.now = now;
    s.origin = origin;
    s.rpId = rpId;
    s.demo = demo;
    s.keys = await createKeyPair();
    s.publicKey = await exportPublicKey(s.keys.publicKey);
    s.refKey = await createHmacKey();
    s.audit = new AuditLog();
    s.staff = new Map(); s.residents = new Map(); s.sessions = new Map(); s.calls = new Map();
    s.reports = []; s.links = new Map(); s.devices = new Map(); s.requests = new Map(); s.failedLogins = new Map();
    return s;
  }

  // ---- Set-up (not reachable from outside) ----

  async addStaff({ id, name, pin, org, department }) {
    const salt = randomId();
    this.staff.set(id, { id, name, org, department, salt, pinHash: await hashPin(pin, salt) });
  }

  // The phone number itself is never written to a record: only a keyed hash of it.
  residentRef(phone) { return hmac(this.refKey, normalisePhone(phone)); }

  async addResident({ phone, name }) {
    const ref = await this.residentRef(phone);
    this.residents.set(ref, { ref, name });
    return ref;
  }

  linkRelatives(refA, labelForB, refB, labelForA) {
    const id = randomId(8);
    this.links.set(id, { id, people: { [refA]: { other: refB, label: labelForB }, [refB]: { other: refA, label: labelForA } } });
    return id;
  }

  // ---- Sessions ----

  #open(kind, subject) {
    const token = randomId(32);
    this.sessions.set(token, { kind, subject, until: this.now() + this.config.sessionTtlMs });
    return token;
  }

  #session(token, kind) {
    const s = this.sessions.get(token);
    if (!s || s.kind !== kind || s.until <= this.now()) fail('signed-out', 'Please sign in again.', 401);
    return s.subject;
  }

  info() { return { publicKey: this.publicKey, demo: this.demo, recordTtlMs: this.config.recordTtlMs }; }

  async staffSignIn({ staffId, pin }) {
    const id = String(staffId ?? '');
    const tries = this.failedLogins.get(id);
    if (tries?.count >= this.config.loginAttempts && tries.until > this.now()) {
      fail('locked', 'Too many attempts. Try again in a few minutes.', 429);
    }
    const staff = this.staff.get(id);
    const ok = sameText(await hashPin(String(pin ?? ''), staff?.salt ?? 'none'), staff?.pinHash ?? '');
    if (!ok) {
      if (staff) {
        const count = (tries && tries.until > this.now() ? tries.count : 0) + 1;
        this.failedLogins.set(id, { count, until: this.now() + this.config.loginLockMs });
      }
      await this.audit.add({ at: this.now(), actor: staff ? id : 'unknown', action: 'staff-sign-in-failed' });
      fail('bad-login', 'Staff ID or PIN is wrong.', 401);
    }
    this.failedLogins.delete(id);
    await this.audit.add({ at: this.now(), actor: id, action: 'staff-sign-in' });
    return { token: this.#open('staff', id), name: staff.name, org: staff.org, department: staff.department };
  }

  // DEMO ONLY. Anyone can sign in with a listed number. A real service would
  // prove the person's identity first, for example with UAE PASS.
  async residentSignIn({ phone }) {
    if (!this.demo) fail('demo-only', 'Resident sign-in needs a real identity provider.', 403);
    const ref = await this.residentRef(phone);
    const resident = this.residents.get(ref) ?? fail('unknown-resident', 'This demo number is not registered.', 404);
    return { token: this.#open('resident', ref), residentRef: ref, name: resident.name, publicKey: this.publicKey };
  }

  // ---- Official calls ----

  async registerCall({ token, phone, reason, channel }) {
    const staff = this.staff.get(this.#session(token, 'staff'));
    if (!has(REASONS, reason) || !has(CHANNELS, channel)) fail('bad-input', 'Choose a reason and a channel.');
    const number = normalisePhone(phone);
    this.#purge();

    const hourAgo = this.now() - 60 * MIN;
    const recent = this.audit.entries.filter((e) => e.actor === staff.id && e.action === 'call-registered' && e.at > hourAgo);
    if (recent.length >= this.config.staffCallsPerHour) {
      await this.audit.add({ at: this.now(), actor: staff.id, action: 'call-limit-reached' });
      fail('too-many-calls', 'Hourly call limit reached. A supervisor must review this account.', 429);
    }

    // The organisation comes from the staff account, never from the request.
    const signed = await createRecord(this.keys.privateKey, {
      org: staff.org, department: staff.department, reason, channel,
      residentRef: await this.residentRef(number), now: this.now(), ttlMs: this.config.recordTtlMs,
    });
    this.calls.set(signed.record.id, { ...signed, staffId: staff.id, masked: maskPhone(number), ended: false });
    await this.audit.add({ at: this.now(), actor: staff.id, action: 'call-registered', call: signed.record.id });
    return { callId: signed.record.id, expiresAt: signed.record.expiresAt };
  }

  async endCall({ token, callId }) {
    const staffId = this.#session(token, 'staff');
    const call = this.calls.get(callId);
    if (!call || call.staffId !== staffId) fail('not-found', 'Call not found.', 404);
    call.ended = true;
    await this.audit.add({ at: this.now(), actor: staffId, action: 'call-ended', call: callId });
    return { ended: true };
  }

  myCalls({ token }) {
    const staffId = this.#session(token, 'staff');
    return [...this.calls.values()].filter((c) => c.staffId === staffId && this.#active(c))
      .map(({ record, masked }) => ({ id: record.id, masked, reason: record.reason, channel: record.channel, expiresAt: record.expiresAt }));
  }

  #active(call) { return !call.ended && call.record.expiresAt > this.now(); }

  #purge() {
    for (const [id, c] of this.calls) if (c.record.expiresAt + this.config.purgeAfterMs < this.now()) this.calls.delete(id);
    for (const [id, r] of this.requests) if (r.details.expiresAt + this.config.purgeAfterMs < this.now()) this.requests.delete(id);
    for (const [t, s] of this.sessions) if (s.until <= this.now()) this.sessions.delete(t);
    this.reports = this.reports.filter((r) => r.at > this.now() - this.config.reportKeepMs);
  }

  // Returns only calls registered to the signed-in resident.
  checkCall({ token }) {
    const ref = this.#session(token, 'resident');
    return [...this.calls.values()].filter((c) => c.record.residentRef === ref && this.#active(c))
      .map(({ record, signature }) => ({ record, signature }));
  }

  // ---- Early warning ----

  reportFailedCheck({ token, claimedOrg, channel, consent }) {
    const ref = this.#session(token, 'resident');
    if (consent !== true) fail('no-consent', 'A report needs the resident’s consent.');
    if (!has(ORGS, claimedOrg) || !has(CHANNELS, channel)) fail('bad-input', 'Choose who the caller claimed to be.');
    const since = this.now() - this.config.warnWindowMs;
    // One resident counts once per organisation per window, so nobody can raise an alert alone.
    if (!this.reports.some((r) => r.ref === ref && r.org === claimedOrg && r.at > since)) {
      this.reports.push({ ref, org: claimedOrg, channel, at: this.now() });
    }
    return { received: true };
  }

  warnings() {
    const since = this.now() - this.config.warnWindowMs;
    return Object.keys(ORGS).flatMap((org) => {
      const people = new Set(this.reports.filter((r) => r.org === org && r.at > since).map((r) => r.ref));
      return people.size >= this.config.warnThreshold ? [{ org, residents: people.size }] : [];
    });
  }

  dashboard({ token }) {
    const staff = this.staff.get(this.#session(token, 'staff'));
    const size = 10 * MIN;
    const end = Math.floor(this.now() / size) * size + size;
    const buckets = Array.from({ length: 12 }, (_, i) => ({ from: end - (12 - i) * size, count: 0 }));
    for (const r of this.reports) {
      if (r.org !== staff.org) continue;
      const b = buckets[Math.floor((r.at - buckets[0].from) / size)];
      if (b) b.count++;
    }
    return { org: staff.org, buckets, bucketMs: size, threshold: this.config.warnThreshold,
      active: this.warnings().find((w) => w.org === staff.org) ?? null };
  }

  // DEMO ONLY. Adds made-up reports so the chart has something to show.
  async seedDemoReports({ org, count = 9 }) {
    if (!this.demo) fail('demo-only', 'Not available.', 403);
    if (!has(ORGS, org)) fail('bad-input', 'Unknown organisation.');
    const shape = [2, 5, 9, 14, 17, 24, 28, 33, 47, 76, 101];
    for (let i = 0; i < Math.min(Number(count) || 0, shape.length); i++) {
      this.reports.push({ ref: `demo-${randomId(6)}`, org, channel: 'phone', at: this.now() - shape[i] * MIN });
    }
    return { added: true };
  }

  // ---- Family calls ----

  #myLinks(ref) { return [...this.links.values()].filter((l) => has(l.people, ref)); }

  relatives({ token }) {
    const ref = this.#session(token, 'resident');
    return this.#myLinks(ref).map((l) => ({
      linkId: l.id, label: l.people[ref].label, ready: this.#devices(l.people[ref].other).length > 0,
    }));
  }

  #devices(ref) { return (this.devices.get(ref) ?? []).filter((d) => d.activeFrom <= this.now()); }

  async enrolDevice({ token, type, credentialId, publicKey }) {
    const ref = this.#session(token, 'resident');
    if (!['passkey', 'demo-key'].includes(type) || (type === 'demo-key' && !this.demo)) fail('bad-input', 'Unsupported device type.');
    try { await importPublicKey(publicKey); } catch { fail('bad-input', 'Invalid device key.'); }
    const list = this.devices.get(ref) ?? [];
    // The first device works at once. Later ones wait, so a thief cannot add a phone and approve straight away.
    const activeFrom = this.now() + (list.length ? this.config.newDeviceWaitMs : 0);
    list.push({ type, credentialId: String(credentialId ?? randomId()), publicKey, activeFrom });
    this.devices.set(ref, list);
    await this.audit.add({ at: this.now(), actor: 'resident', action: 'device-enrolled', type });
    return { activeFrom };
  }

  async askRelative({ token, linkId, amount }) {
    const ref = this.#session(token, 'resident');
    const link = this.links.get(linkId);
    if (!link || !has(link.people, ref)) fail('not-found', 'Relative not found.', 404);
    const value = Number(amount);
    if (!Number.isInteger(value) || value < 1 || value > 10_000_000) fail('bad-input', 'Enter the amount in whole dirhams.');
    const details = { id: randomId(), from: ref, to: link.people[ref].other, amount: value, currency: 'AED',
      createdAt: this.now(), expiresAt: this.now() + this.config.familyTtlMs };
    this.requests.set(details.id, { details, linkId, status: 'waiting', challenge: await hashObject(details) });
    return { requestId: details.id, expiresAt: details.expiresAt };
  }

  #status(r) { return r.status === 'waiting' && r.details.expiresAt <= this.now() ? 'no-answer' : r.status; }

  requestStatus({ token, requestId }) {
    const ref = this.#session(token, 'resident');
    const r = this.requests.get(requestId);
    if (!r || r.details.from !== ref) fail('not-found', 'Request not found.', 404);
    return { status: this.#status(r), amount: r.details.amount, method: r.method ?? null, expiresAt: r.details.expiresAt };
  }

  pendingRequests({ token }) {
    const ref = this.#session(token, 'resident');
    const devices = this.#devices(ref).map(({ type, credentialId }) => ({ type, credentialId }));
    const requests = [...this.requests.values()].filter((r) => r.details.to === ref && this.#status(r) === 'waiting')
      .map((r) => ({ id: r.details.id, from: this.links.get(r.linkId).people[ref].label, amount: r.details.amount,
        currency: r.details.currency, expiresAt: r.details.expiresAt, challenge: r.challenge }));
    return { devices, requests };
  }

  async answerRequest({ token, requestId, approve, proof }) {
    const ref = this.#session(token, 'resident');
    const r = this.requests.get(requestId);
    if (!r || r.details.to !== ref) fail('not-found', 'Request not found.', 404);
    if (this.#status(r) !== 'waiting') fail('closed', 'This request is already closed.', 409);
    if (approve !== true) {
      r.status = 'denied'; // Saying no is always easy: it needs no fingerprint.
    } else {
      const device = this.#devices(ref).find((d) => d.credentialId === proof?.credentialId)
        ?? fail('no-device', 'This device is not set up, or is still in its waiting period.', 403);
      const ok = device.type === 'passkey'
        ? await verifyPasskey(proof, { publicKey: device.publicKey, challenge: r.challenge, origin: this.origin, rpId: this.rpId })
        : await verifyObject(await importPublicKey(device.publicKey), { challenge: r.challenge }, proof.signature);
      if (!ok) fail('bad-proof', 'The approval could not be checked.', 403);
      if (this.#status(r) !== 'waiting') fail('closed', 'This request is already closed.', 409);
      r.status = 'approved';
      r.method = device.type;
    }
    await this.audit.add({ at: this.now(), actor: 'resident', action: `family-${r.status}` });
    return { status: r.status };
  }
}
