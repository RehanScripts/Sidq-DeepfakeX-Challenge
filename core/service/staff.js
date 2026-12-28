// Staff accounts, sign-in with passkeys, and connected phone systems.

import { hashText, hmac, importPublicKey, randomId, sameText, verifyObject } from '../crypto.js';
import { verifyPasskey } from '../passkey.js';
import { cleanCode, cleanName, fail, has, shortCode } from './shared.js';

const ROLES = ['officer', 'supervisor', 'admin'];
const STAFF_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{1,31}$/;
const CHALLENGE_MS = 3 * 60_000;

const publicStaff = ({ id, name, org, department, role, status, createdAt, lastSeenAt }) =>
  ({ id, name, org, department, role, status, createdAt, lastSeenAt });

export const staffMethods = {
  // ---- Accounts ----

  // Used by the command line for the first administrator, and by inviteStaff.
  async createStaff({ id, name, org, department, role }, actor) {
    if (!STAFF_ID.test(id ?? '')) fail('bad-input', 'Staff ID must be 2 to 32 letters, digits, dots or hyphens.');
    if (!ROLES.includes(role)) fail('bad-input', 'Choose a role.');
    if (!has(this.catalog.orgs, org)) fail('bad-input', 'Unknown organisation.');
    if (!has(this.catalog.orgs[org].departments, department)) fail('bad-input', 'Unknown department.');
    if (this.store.get('staff', id)) fail('exists', 'This staff ID already exists.', 409);
    const code = shortCode(12);
    this.store.insert('staff', { id, name: cleanName(name), org, department, role, status: 'invited',
      inviteHash: await hashText(cleanCode(code)), inviteUntil: this.now() + this.config.inviteMs, createdAt: this.now() });
    await this.audit.add(actor, 'staff-invited', { target: id, org });
    return { id, setupCode: code, validUntil: this.now() + this.config.inviteMs };
  },

  inviteStaff(me, { id, name, department, role }) {
    return this.createStaff({ id, name, department, role, org: me.org }, me.id);
  },

  // For a lost phone or laptop: removes every passkey and signs the person out everywhere.
  async renewInvite(me, { id }) {
    const staff = this.colleague(me, id);
    if (staff.id === me.id) fail('not-allowed', 'Ask another administrator to reset your own account.', 403);
    const code = shortCode(12);
    this.store.remove('staffPasskeys', { staffId: id });
    this.store.remove('sessions', { subject: id });
    this.store.update('staff', id, { status: 'invited', inviteHash: await hashText(cleanCode(code)), inviteUntil: this.now() + this.config.inviteMs });
    await this.audit.add(me.id, 'staff-reset', { target: id, org: me.org });
    return { id, setupCode: code, validUntil: this.now() + this.config.inviteMs };
  },

  colleague(me, id) {
    const staff = this.store.get('staff', String(id ?? ''));
    if (!staff || staff.org !== me.org) fail('not-found', 'Staff member not found.', 404);
    return staff;
  },

  listStaff(me) {
    const where = me.role === 'admin' ? { org: me.org } : { org: me.org, role: 'officer' };
    return this.store.list('staff', where, { by: 'name' }).map(publicStaff);
  },

  async setStaffStatus(me, { id, status }) {
    const staff = this.colleague(me, id);
    if (staff.id === me.id) fail('not-allowed', 'You cannot change your own account.', 403);
    if (me.role === 'supervisor' && staff.role !== 'officer') fail('not-allowed', 'Supervisors can only change officers.', 403);
    if (!['active', 'suspended'].includes(status)) fail('bad-input', 'Unknown status.');
    if (status === 'active' && !this.store.count('staffPasskeys', { staffId: id })) fail('bad-input', 'This person still has to set up a passkey.');
    this.store.update('staff', id, { status });
    if (status === 'suspended') {
      this.store.remove('sessions', { subject: id });
      for (const c of this.store.list('calls', { staffId: id, endedAt: null, expiresAt: { gt: this.now() } })) {
        this.store.update('calls', c.id, { endedAt: this.now(), endedBy: me.id });
      }
    }
    await this.audit.add(me.id, `staff-${status}`, { target: id, org: me.org });
    return { id, status };
  },

  // ---- Sign-in ----

  async staffBegin({ staffId }) {
    const id = String(staffId ?? '').slice(0, 64);
    const challenge = randomId(32);
    this.store.insert('challenges', { id: challenge, purpose: 'staff', subject: id, until: this.now() + CHALLENGE_MS });
    const passkeys = this.store.list('staffPasskeys', { staffId: id }).map((p) => p.id);
    // Unknown IDs get a stable made-up answer, so this cannot be used to find out who works here.
    return { challenge, passkeys: passkeys.length ? passkeys : [await hmac(this.keyring.refKey, `no-staff:${id}`)] };
  },

  async staffEnrol({ staffId, setupCode, passkey }) {
    const staff = this.store.get('staff', String(staffId ?? ''));
    const given = await hashText(cleanCode(setupCode));
    const ok = staff?.status === 'invited' && staff.inviteUntil > this.now() && sameText(given, staff.inviteHash ?? '');
    if (!ok) {
      await this.audit.add(staff?.id ?? 'unknown', 'staff-setup-failed', { org: staff?.org ?? null });
      fail('bad-login', 'The staff ID or setup code is wrong or has expired.', 401);
    }
    await this.checkDevice(passkey);
    if (this.store.get('staffPasskeys', passkey.credentialId)) fail('exists', 'This passkey is already in use.', 409);
    this.store.update('staff', staff.id, { status: 'active', inviteHash: null, inviteUntil: null, lastSeenAt: this.now() });
    this.store.insert('staffPasskeys', { id: passkey.credentialId, staffId: staff.id, type: passkey.type, publicKey: passkey.publicKey, createdAt: this.now() });
    await this.audit.add(staff.id, 'staff-setup', { target: staff.id, org: staff.org });
    return { token: await this.openSession('staff', staff.id) };
  },

  async staffSignIn({ staffId, proof }) {
    const id = String(staffId ?? '');
    const challenge = this.store.get('challenges', String(proof?.challenge ?? ''));
    if (challenge) this.store.remove('challenges', { id: challenge.id }); // each challenge works once
    const staff = this.store.get('staff', id);
    const passkey = this.store.get('staffPasskeys', String(proof?.credentialId ?? ''));
    const ok = challenge?.purpose === 'staff' && challenge.subject === id && challenge.until > this.now()
      && staff?.status === 'active' && passkey?.staffId === id && await this.checkProof(passkey, proof, challenge.id);
    if (!ok) {
      await this.audit.add(staff?.id ?? 'unknown', 'staff-sign-in-failed', { org: staff?.org ?? null });
      fail('bad-login', 'Sign-in failed. Check your staff ID, or ask an administrator.', 401);
    }
    this.store.update('staff', id, { lastSeenAt: this.now() });
    await this.audit.add(id, 'staff-sign-in', { org: staff.org });
    return { token: await this.openSession('staff', id) };
  },

  async checkDevice(device) {
    const { type, credentialId, publicKey } = device ?? {};
    if (!['passkey', 'demo-key'].includes(type) || (type === 'demo-key' && !this.demo)) fail('bad-input', 'Unsupported device type.');
    if (typeof credentialId !== 'string' || !/^[A-Za-z0-9_-]{8,1400}$/.test(credentialId)) fail('bad-input', 'Invalid passkey.');
    try { await importPublicKey(publicKey); } catch { fail('bad-input', 'Invalid passkey.'); }
  },

  async checkProof(device, proof, challenge) {
    return device.type === 'passkey'
      ? verifyPasskey(proof, { publicKey: device.publicKey, challenge, origin: this.origin, rpId: this.rpId })
      : this.demo && verifyObject(await importPublicKey(device.publicKey), { challenge }, proof.signature);
  },

  staffMe(me) { return publicStaff(me); },

  async staffSignOut(me) {
    this.store.remove('sessions', { id: me.sessionId });
    await this.audit.add(me.id, 'staff-sign-out', { org: me.org });
    return { signedOut: true };
  },

  async demoStaffSignIn({ staffId }) {
    const staff = this.store.get('staff', String(staffId ?? ''));
    if (staff?.status !== 'active') fail('bad-login', 'Unknown demo account.', 401);
    return { token: await this.openSession('staff', staff.id) };
  },

  // ---- Connected phone systems ----

  listIntegrations(me) {
    return this.store.list('integrations', { org: me.org }, { by: 'createdAt', desc: true })
      .map(({ id, name, department, status, createdAt, lastUsedAt }) => ({ id, name, department, status, createdAt, lastUsedAt }));
  },

  async createIntegration(me, { name, department }) {
    if (!has(this.catalog.orgs[me.org].departments, department)) fail('bad-input', 'Unknown department.');
    const secret = `sidq_${randomId(32)}`;
    const id = randomId(6);
    this.store.insert('integrations', { id, name: cleanName(name), org: me.org, department, secretHash: await hashText(secret), status: 'active', createdAt: this.now() });
    await this.audit.add(me.id, 'integration-created', { target: id, org: me.org });
    return { id, secret }; // shown once, never stored
  },

  async revokeIntegration(me, { id }) {
    const integration = this.store.get('integrations', String(id ?? ''));
    if (!integration || integration.org !== me.org) fail('not-found', 'Integration not found.', 404);
    this.store.update('integrations', id, { status: 'revoked' });
    await this.audit.add(me.id, 'integration-revoked', { target: id, org: me.org });
    return { id, status: 'revoked' };
  },

  async integrationFor(secret) {
    const [found] = secret ? this.store.list('integrations', { secretHash: await hashText(secret), status: 'active' }) : [];
    if (!found) fail('signed-out', 'The integration key is not valid.', 401);
    this.store.update('integrations', found.id, { lastUsedAt: this.now() });
    return found;
  },

  // ---- Audit trail ----

  async auditTrail(me, { before } = {}) {
    const where = { org: me.org };
    if (Number.isInteger(before)) where.n = { lt: before };
    const name = this.actorName(me.org);
    const entries = this.store.list('audit', where, { by: 'n', desc: true, limit: 50 });
    return { entries: entries.map(({ n, at, actor, action, target }) => ({ n, at, actor: name(actor), action, target })), ...(before ? {} : { chain: await this.audit.check() }) };
  },
};
