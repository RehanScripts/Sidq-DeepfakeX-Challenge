// Sidq's rules. The Node server exposes this class over HTTP, and the GitHub Pages
// demo runs the very same class inside the browser.
//
// Every request goes through handle(). It looks up who may call the method in
// ACCESS below, checks the session, and only then runs it. A method that is not
// listed cannot be called.

import { hashText, hmac, randomId } from './crypto.js';
import { checkCatalog } from './catalog.js';
import { Keyring } from './keyring.js';
import { AuditLog } from './audit.js';
import { fail, normalisePhone } from './service/shared.js';
import { staffMethods } from './service/staff.js';
import { callMethods } from './service/calls.js';
import { alertMethods } from './service/alerts.js';
import { familyMethods } from './service/family.js';

export { SidqError, normalisePhone } from './service/shared.js';

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const DEFAULTS = {
  recordTtlMs: 15 * MIN,          // how long a registered call stays valid
  staffSessionMs: 12 * HOUR, staffIdleMs: 30 * MIN,
  residentSessionMs: 30 * DAY,
  inviteMs: 24 * HOUR,            // a new member of staff has a day to set up a passkey
  staffCallsPerHour: 60,          // more than this is blocked and logged
  checksPerMinute: 30, familyPerHour: 20,
  familyTtlMs: 2 * MIN,           // a relative has two minutes to answer
  familyCodeMs: 15 * MIN,
  newDeviceWaitMs: 24 * HOUR,     // a replacement phone cannot approve at once
  warnWindowMs: HOUR, warnThreshold: 5,
  autoPublishAlerts: false,       // a supervisor reviews each alert first
  alertMs: 6 * HOUR,
  keepCallsMs: 90 * DAY, keepReportsMs: 30 * DAY, keepRequestsMs: DAY,
};

const OFFICER = ['officer', 'supervisor'], SUPERVISOR = ['supervisor'], ADMIN = ['admin'];
export const ACCESS = {
  info: 'public', warnings: 'public', staffBegin: 'public', staffEnrol: 'public', staffSignIn: 'public',
  demoStaffSignIn: 'demo', demoResidentSignIn: 'demo', seedDemoReports: 'demo',
  staffMe: 'staff', staffSignOut: 'staff',
  registerCall: OFFICER, endCall: OFFICER, myCalls: OFFICER,
  orgCalls: SUPERVISOR, overview: SUPERVISOR, alerts: SUPERVISOR, decideAlert: SUPERVISOR,
  auditTrail: [...SUPERVISOR, ...ADMIN], listStaff: [...SUPERVISOR, ...ADMIN], setStaffStatus: [...SUPERVISOR, ...ADMIN],
  inviteStaff: ADMIN, renewInvite: ADMIN, listIntegrations: ADMIN, createIntegration: ADMIN, revokeIntegration: ADMIN,
  residentMe: 'resident', residentSignOut: 'resident', deleteMyData: 'resident',
  checkCall: 'resident', reportFailedCheck: 'resident',
  relatives: 'resident', createFamilyCode: 'resident', useFamilyCode: 'resident', removeRelative: 'resident',
  enrolDevice: 'resident', removeDevice: 'resident', askRelative: 'resident', requestStatus: 'resident',
  pendingRequests: 'resident', answerRequest: 'resident',
};

export class SidqService {
  static async create({ store, vault, catalog, origin, rpId, config = {}, now = Date.now, demo = false, identity = demo ? 'demo' : 'oidc' }) {
    const s = new SidqService();
    Object.assign(s, { store, catalog: checkCatalog(catalog), origin, rpId, now, demo, identity, config: { ...DEFAULTS, ...config } });
    s.keyring = await Keyring.open(store, vault, now);
    s.audit = new AuditLog(store, now);
    return s;
  }

  async handle(method, params = {}, token = null) {
    if (!Object.hasOwn(ACCESS, method)) fail('not-found', 'Unknown method.', 404);
    const access = ACCESS[method];
    if (access === 'demo' && !this.demo) fail('not-found', 'Unknown method.', 404);
    if (access === 'public' || access === 'demo') return this[method](params);
    const me = await this.#session(token, access === 'resident' ? 'resident' : 'staff');
    if (Array.isArray(access) && !access.includes(me.role)) fail('not-allowed', 'Your role does not allow this.', 403);
    return this[method](me, params);
  }

  info() {
    return { catalog: this.catalog, demo: this.demo, identity: this.identity, keys: this.keyring.publicKeys(this.config.recordTtlMs * 2),
      recordTtlMs: this.config.recordTtlMs };
  }

  residentRef(phone) { return hmac(this.keyring.refKey, normalisePhone(phone)); }

  // Only the hash of a session token is stored, so a stolen database cannot be used to sign in.
  async openSession(kind, subject) {
    const token = randomId(32);
    const at = this.now();
    this.store.insert('sessions', { id: await hashText(token), kind, subject, createdAt: at, seenAt: at,
      until: at + (kind === 'staff' ? this.config.staffSessionMs : this.config.residentSessionMs) });
    return token;
  }

  async #session(token, kind) {
    const s = token ? this.store.get('sessions', await hashText(token)) : null;
    const now = this.now();
    if (!s || s.kind !== kind || s.until <= now) fail('signed-out', 'Please sign in again.', 401);
    if (kind === 'resident') return { ref: s.subject, sessionId: s.id };
    if (s.seenAt + this.config.staffIdleMs <= now) fail('signed-out', 'You were signed out because the page was idle.', 401);
    const staff = this.store.get('staff', s.subject);
    if (staff?.status !== 'active') fail('signed-out', 'This account is not active.', 401);
    if (now - s.seenAt > MIN) this.store.update('sessions', s.id, { seenAt: now });
    return { ...staff, sessionId: s.id };
  }

  // Deletes what is no longer needed. The server runs this every few minutes.
  cleanUp() {
    const now = this.now(), { store, config } = this;
    store.remove('sessions', { until: { lt: now } });
    store.remove('challenges', { until: { lt: now } });
    store.remove('linkCodes', { until: { lt: now } });
    store.remove('calls', { expiresAt: { lt: now - config.keepCallsMs } });
    store.remove('checks', { at: { lt: now - config.keepCallsMs } });
    store.remove('reports', { at: { lt: now - config.keepReportsMs } });
    store.remove('requests', { expiresAt: { lt: now - config.keepRequestsMs } });
  }
}

for (const methods of [staffMethods, callMethods, alertMethods, familyMethods]) {
  for (const [name, fn] of Object.entries(methods)) {
    if (name in SidqService.prototype) throw new Error(`Duplicate method ${name}`);
    SidqService.prototype[name] = fn;
  }
}
