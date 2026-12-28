// The call record: a short statement signed by the register.
// "This department is calling this resident, for this reason, until this time."

import { signObject, verifyObject, randomId } from './crypto.js';

export const RECORD_VERSION = 2;
const CLOCK_SKEW_MS = 30_000;

export async function createRecord({ kid, privateKey }, { org, department, reason, channel, residentRef, now, ttlMs }) {
  const record = {
    v: RECORD_VERSION, kid, id: randomId(), org, department, reason, channel, residentRef,
    issuedAt: now, expiresAt: now + ttlMs,
  };
  return { record, signature: await signObject(privateKey, record) };
}

// Runs on the resident's own device. The device does not trust the server's
// answer or the network: it checks the signature and every rule itself.
// `keys` maps each key id to a public key, so keys can be replaced safely.
export async function verifyRecord({ record, signature }, keys, { residentRef, now }) {
  if (!record || record.v !== RECORD_VERSION) return { ok: false, code: 'bad-format' };
  const key = Object.hasOwn(keys, record.kid) ? keys[record.kid] : null;
  if (!key) return { ok: false, code: 'unknown-key' };
  if (!(await verifyObject(key, record, signature))) return { ok: false, code: 'bad-signature' };
  if (record.residentRef !== residentRef) return { ok: false, code: 'wrong-resident' };
  if (record.issuedAt > now + CLOCK_SKEW_MS) return { ok: false, code: 'not-yet-valid' };
  if (record.expiresAt <= now) return { ok: false, code: 'expired' };
  return { ok: true, code: 'verified' };
}
