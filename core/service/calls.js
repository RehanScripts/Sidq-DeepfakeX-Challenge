// Registering official calls, and checking them from the resident's phone.

import { randomId } from '../crypto.js';
import { createRecord } from '../records.js';
import { fail, has, maskPhone, normalisePhone } from './shared.js';

const HOUR = 3_600_000, DAY = 24 * HOUR;
const view = (c) => ({ id: c.id, masked: c.masked, ...(({ reason, channel }) => ({ reason, channel }))(JSON.parse(c.record)),
  department: c.department, staffId: c.staffId, source: c.source, issuedAt: c.issuedAt, expiresAt: c.expiresAt,
  endedAt: c.endedAt, checked: c.firstCheckedAt !== null });

export const callMethods = {
  registerCall(me, { phone, reason, channel }) {
    return this.saveCall({ org: me.org, department: me.department, staffId: me.id, source: 'portal', phone, reason, channel });
  },

  // Called by an organisation's own phone system, so officers do not need to do anything extra.
  async registerCallFromSystem(secret, { phone, reason, channel = 'phone', agent, externalId }) {
    const system = await this.integrationFor(secret);
    const staffId = `${system.id}:${String(agent ?? 'unknown').replace(/[^\w.@-]/g, '').slice(0, 40)}`;
    const external = externalId == null ? null : `${system.id}:${String(externalId).slice(0, 100)}`;
    if (external) {
      const [again] = this.store.list('calls', { externalId: external });
      if (again) return { callId: again.id, expiresAt: again.expiresAt }; // a retry never makes a second record
    }
    return this.saveCall({ org: system.org, department: system.department, staffId, source: 'system', externalId: external, phone, reason, channel });
  },

  async endCallFromSystem(secret, callId) {
    const system = await this.integrationFor(secret);
    const call = this.store.get('calls', String(callId ?? ''));
    if (!call || !call.staffId.startsWith(`${system.id}:`)) fail('not-found', 'Call not found.', 404);
    return this.closeCall(call, call.staffId);
  },

  async saveCall({ org, department, staffId, source, externalId = null, phone, reason, channel }) {
    if (!has(this.catalog.orgs[org].reasons, reason)) fail('bad-input', 'Choose a reason from the list.');
    if (!has(this.catalog.channels, channel)) fail('bad-input', 'Choose how you are calling.');
    const number = normalisePhone(phone);
    const now = this.now();
    // The organisation comes from the account, never from the request.
    const { record, signature } = await createRecord(await this.keyring.active(), {
      org, department, reason, channel, residentRef: await this.residentRef(number), now, ttlMs: this.config.recordTtlMs,
    });
    // No waiting between this count and the insert, so parallel requests cannot pass the limit.
    if (this.store.count('calls', { staffId, issuedAt: { gt: now - HOUR } }) >= this.config.staffCallsPerHour) {
      await this.audit.add(staffId, 'call-limit-reached', { org });
      fail('too-many-calls', 'Hourly call limit reached. Please contact your supervisor.', 429);
    }
    if (externalId && this.store.count('calls', { externalId })) fail('exists', 'This call is already being registered.', 409);
    this.store.insert('calls', { id: record.id, record: JSON.stringify(record), signature, org, department, residentRef: record.residentRef,
      staffId, source, externalId, masked: maskPhone(number), issuedAt: now, expiresAt: record.expiresAt });
    await this.audit.add(staffId, 'call-registered', { target: record.id, org });
    return { callId: record.id, expiresAt: record.expiresAt };
  },

  endCall(me, { callId }) {
    const call = this.store.get('calls', String(callId ?? ''));
    const allowed = call && (call.staffId === me.id || (me.role === 'supervisor' && call.org === me.org));
    if (!allowed) fail('not-found', 'Call not found.', 404);
    return this.closeCall(call, me.id);
  },

  async closeCall(call, actor) {
    if (!call.endedAt) {
      this.store.update('calls', call.id, { endedAt: this.now(), endedBy: actor });
      await this.audit.add(actor, 'call-ended', { target: call.id, org: call.org });
    }
    return { callId: call.id, ended: true };
  },

  myCalls(me) { return this.store.list('calls', { staffId: me.id }, { by: 'issuedAt', desc: true, limit: 20 }).map(view); },

  // "Contact centre, agent-7" is easier to read than the system's id.
  actorName(org) {
    const systems = new Map(this.store.list('integrations', { org }).map((i) => [i.id, i.name]));
    return (actor) => {
      const [id, agent] = String(actor ?? '').split(':');
      return agent && systems.has(id) ? `${systems.get(id)}, ${agent}` : actor;
    };
  },

  orgCalls(me) { const name = this.actorName(me.org); return this.store.list('calls', { org: me.org, endedAt: null, expiresAt: { gt: this.now() } }, { by: 'issuedAt', desc: true, limit: 200 })
    .map((c) => ({ ...view(c), staffId: name(c.staffId) })); },

  // Only calls registered to the signed-in resident are returned. The phone then checks each signature.
  checkCall(me) {
    const now = this.now();
    const row = this.store.get('sessions', me.sessionId);
    this.checkTimes ??= new Map();
    const recent = (this.checkTimes.get(row.id) ?? []).filter((t) => t > now - 60_000);
    if (recent.length >= this.config.checksPerMinute) fail('slow-down', 'Too many checks. Wait a moment.', 429);
    this.checkTimes.set(row.id, [...recent, now]);
    if (this.checkTimes.size > 10_000) this.checkTimes.clear();

    const calls = this.store.list('calls', { residentRef: me.ref, endedAt: null, expiresAt: { gt: now } });
    for (const c of calls) if (c.firstCheckedAt === null) this.store.update('calls', c.id, { firstCheckedAt: now });
    this.store.insert('checks', { id: randomId(), result: calls.length ? 'found' : 'none', org: calls[0]?.org ?? null, at: now });
    return calls.map((c) => ({ record: JSON.parse(c.record), signature: c.signature }));
  },

  // The numbers a pilot needs: are calls being registered, and do residents check them?
  overview(me) {
    const now = this.now();
    const summary = (since) => {
      const calls = this.store.list('calls', { org: me.org, issuedAt: { gt: since } });
      const waits = calls.filter((c) => c.firstCheckedAt).map((c) => (c.firstCheckedAt - c.issuedAt) / 1000).sort((a, b) => a - b);
      return { calls: calls.length, checked: waits.length, medianSeconds: waits.length ? Math.round(waits[Math.floor(waits.length / 2)]) : null,
        fromSystems: calls.filter((c) => c.source === 'system').length,
        reports: this.store.count('reports', { org: me.org, at: { gt: since } }) };
    };
    const size = 10 * 60_000, end = Math.floor(now / size) * size + size;
    const buckets = Array.from({ length: 12 }, (_, i) => ({ from: end - (12 - i) * size, count: 0 }));
    for (const r of this.store.list('reports', { org: me.org, at: { gt: buckets[0].from - 1 } })) {
      const b = buckets[Math.floor((r.at - buckets[0].from) / size)];
      if (b) b.count++;
    }
    return { active: this.store.count('calls', { org: me.org, endedAt: null, expiresAt: { gt: now } }),
      day: summary(now - DAY), week: summary(now - 7 * DAY), buckets,
      waitingAlerts: this.store.count('alerts', { org: me.org, state: 'suggested' }), threshold: this.config.warnThreshold };
  },
};
