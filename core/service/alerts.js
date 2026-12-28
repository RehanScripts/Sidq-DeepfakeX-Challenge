// Reports of failed checks, and the public warnings that grow out of them.

import { randomId } from '../crypto.js';
import { fail, has } from './shared.js';

export const alertMethods = {
  async reportFailedCheck(me, { claimedOrg, channel, consent }) {
    if (consent !== true) fail('no-consent', 'A report needs the resident’s consent.');
    if (!has(this.catalog.orgs, claimedOrg) || !has(this.catalog.channels, channel)) fail('bad-input', 'Choose who the caller claimed to be.');
    const now = this.now();
    // One resident counts once per organisation per window, so nobody can raise an alert alone.
    if (!this.store.count('reports', { residentRef: me.ref, org: claimedOrg, at: { gt: now - this.config.warnWindowMs } })) {
      this.store.insert('reports', { id: randomId(), residentRef: me.ref, org: claimedOrg, channel, at: now });
      await this.considerAlert(claimedOrg);
    }
    return { received: true };
  },

  async considerAlert(org) {
    const now = this.now();
    const [last] = this.store.list('alerts', { org }, { by: 'openedAt', desc: true, limit: 1 });
    if (last && (last.state === 'suggested' || (last.state === 'published' && last.endsAt > now))) {
      if (last.state === 'suggested') this.store.update('alerts', last.id, { residents: this.reporters(org, now - this.config.warnWindowMs) });
      return;
    }
    // After a decision, only newer reports count towards the next alert.
    const since = Math.max(now - this.config.warnWindowMs, last?.decidedAt ?? 0);
    const residents = this.reporters(org, since);
    if (residents < this.config.warnThreshold) return;
    const auto = this.config.autoPublishAlerts;
    const id = randomId(8);
    this.store.insert('alerts', { id, org, state: auto ? 'published' : 'suggested', residents, openedAt: now,
      ...(auto && { decidedAt: now, decidedBy: 'automatic', endsAt: now + this.config.alertMs }) });
    await this.audit.add('system', auto ? 'alert-published' : 'alert-suggested', { target: id, org });
  },

  reporters(org, since) { return new Set(this.store.list('reports', { org, at: { gt: since } }).map((r) => r.residentRef)).size; },

  alerts(me) {
    return this.store.list('alerts', { org: me.org }, { by: 'openedAt', desc: true, limit: 50 })
      .map(({ id, state, residents, openedAt, decidedAt, decidedBy, endsAt }) => ({ id, state: state === 'published' && endsAt <= this.now() ? 'ended' : state, residents, openedAt, decidedAt, decidedBy, endsAt }));
  },

  async decideAlert(me, { id, decision }) {
    const alert = this.store.get('alerts', String(id ?? ''));
    if (!alert || alert.org !== me.org) fail('not-found', 'Alert not found.', 404);
    const now = this.now();
    const next = { publish: ['suggested', 'published'], dismiss: ['suggested', 'dismissed'], end: ['published', 'ended'] }[decision];
    if (!next || alert.state !== next[0]) fail('closed', 'This alert was already decided.', 409);
    this.store.update('alerts', id, { state: next[1], decidedAt: now, decidedBy: me.id, endsAt: decision === 'publish' ? now + this.config.alertMs : now });
    await this.audit.add(me.id, `alert-${next[1]}`, { target: id, org: me.org });
    return { id, state: next[1] };
  },

  // What every resident sees.
  warnings() {
    return this.store.list('alerts', { state: 'published', endsAt: { gt: this.now() } }).map(({ org, endsAt }) => ({ org, endsAt }));
  },

  // DEMO ONLY. Adds made-up reports so the chart has something to show.
  async seedDemoReports({ org }) {
    if (!has(this.catalog.orgs, org)) fail('bad-input', 'Unknown organisation.');
    for (const minutes of [101, 76, 47, 33, 28, 24, 17, 14, 9, 5, 2]) {
      this.store.insert('reports', { id: randomId(), residentRef: `demo-${randomId(6)}`, org, channel: 'phone', at: this.now() - minutes * 60_000 });
    }
    await this.considerAlert(org);
    return { added: true };
  },
};
