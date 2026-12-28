// The resident's app. Used full screen by resident.html, and inside phone frames in the demo.
import { Client, importKeys, info } from './api.js';
import { fill, h, money } from './dom.js';
import { translate } from './text.js';
import * as device from './device.js';
import { verifyRecord } from '../core/records.js';

const clock = (ms) => new Date(ms).toLocaleString('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' });

export class ResidentApp {
  constructor({ phone = null, title = 'Sidq صدق', frame = false, pollMs = 4000, client = new Client() } = {}) {
    Object.assign(this, { phone, title, frame, pollMs, client });
    this.lang = !frame && navigator.language?.startsWith('ar') ? 'ar' : 'en';
    this.view = { name: 'home' };
    this.data = { warnings: [], relatives: [], devices: [], requests: [] };
    this.incoming = null;     // the pretend phone call, set by the demo
    this.intercept = null;    // the demo's "attacker on the network"
    this.onCheck = () => {};
    this.el = h('div', { class: frame ? 'phone' : 'app' });
  }

  async start() {
    this.info = await info();
    this.canPasskey = await device.hasBuiltInPasskey();
    if (this.phone) await this.client.call('demoResidentSignIn', { phone: this.phone });
    await this.load();
    this.timer = setInterval(() => { if (this.me && document.visibilityState === 'visible') this.refresh().catch(() => {}); }, this.pollMs);
    return this;
  }

  stop() { clearInterval(this.timer); }

  async load() {
    try {
      this.me = await this.client.call('residentMe');
      this.keys = await importKeys(this.me.keys);
      await this.refresh();
      this.go('home');
    } catch (e) {
      this.me = null;
      this.go('welcome', { offline: e.code === 'offline' });
    }
  }

  t(key, values) { return translate(this.lang, key, values); }
  text(entry) { return entry[this.lang]; }
  api(method, params) { return this.client.call(method, params); }
  go(name, extra = {}) { this.view = { name, ...extra }; this.render(); }
  get catalog() { return this.info.catalog; }

  setCall(incoming, intercept = null) { Object.assign(this, { incoming, intercept }); this.go('home'); }

  async refresh() {
    const [warnings, relatives, pending] = await Promise.all([this.api('warnings'), this.api('relatives'), this.api('pendingRequests')]);
    const next = { warnings, relatives, ...pending };
    const changed = JSON.stringify(next) !== JSON.stringify(this.data);
    this.data = next;
    if (this.view.name === 'waiting') {
      const s = await this.api('requestStatus', { requestId: this.view.requestId });
      if (s.status !== 'waiting') return this.go('answer', { ...this.view, name: 'answer', status: s.status, method: s.method });
    }
    if (changed && this.view.name === 'home') this.render();
    if (changed && this.view.name === 'account' && !this.el.contains(document.activeElement)) this.render();
  }

  // ---- Actions ----

  async check() {
    this.go('checking');
    const started = performance.now();
    let result;
    try {
      let found = await this.api('checkCall');
      if (this.intercept) found = await this.intercept(found);
      const verify = () => Promise.all(found.map(async (signed) => ({ record: signed.record, ...(await verifyRecord(signed, this.keys, { residentRef: this.me.residentRef, now: Date.now() })) })));
      let checked = await verify();
      if (checked.some((c) => c.code === 'unknown-key')) { // the register may have a new signing key
        this.keys = await importKeys((await info()).keys);
        checked = await verify();
      }
      const good = checked.filter((c) => c.ok);
      result = { ok: good.length > 0, records: good.map((c) => c.record), code: good.length ? 'verified' : checked[0]?.code ?? 'no-record' };
    } catch (e) {
      if (e.code === 'signed-out') return this.load();
      if (e.code === 'slow-down') return this.go('home', { error: 'tooMany' });
      result = { ok: false, records: [], code: 'offline' };
    }
    result.ms = performance.now() - started;
    this.onCheck(result);
    return this.go(result.ok ? 'verified' : 'notVerified', { result });
  }

  async report(claimedOrg, channel) {
    await this.api('reportFailedCheck', { claimedOrg, channel, consent: true });
    await this.refresh();
    this.go('thanks');
  }

  async ask(relative, amount) {
    try {
      const { requestId } = await this.api('askRelative', { linkId: relative.linkId, amount });
      this.go('waiting', { requestId, relative, amount });
    } catch (e) { this.go('askForm', { relative, error: e.message }); }
  }

  async setUp(real) {
    try {
      await this.api('enrolDevice', real ? await device.createPasskey(this.me.name) : await device.createDemoKey());
      await this.refresh();
      this.go('home');
    } catch { this.go('home', { error: 'failed' }); }
  }

  async answer(request, yes) {
    try {
      const ready = this.data.devices.filter((d) => d.activeFrom <= Date.now()).map((d) => d.credentialId);
      const proof = yes ? await device.sign(ready, request.challenge) : undefined;
      await this.api('answerRequest', { requestId: request.id, approve: yes, proof });
      await this.refresh();
      this.go('answered');
    } catch { this.go('home', { error: 'failed' }); }
  }

  async leave(method) {
    await this.api(method).catch(() => {});
    this.me = null;
    this.go('welcome');
  }

  // ---- Screens ----

  render() {
    const focusKey = this.el.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    if (!this.frame) { document.documentElement.lang = this.lang; }
    fill(this.el,
      this.incoming && h('div', { class: 'oncall' }, h('b', {}, 'On a call'), h('span', {}, `Screen shows “${this.incoming.shows}”`)),
      h('div', { class: 'appbar' }, h('span', {}, this.title),
        h('button', { class: 'lang', onclick: () => { this.lang = this.lang === 'en' ? 'ar' : 'en'; this.render(); }, 'data-k': 'lang', lang: this.lang === 'en' ? 'ar' : 'en' }, this.lang === 'en' ? 'العربية' : 'English')),
      h('div', { class: 'screen', dir: this.lang === 'ar' ? 'rtl' : 'ltr', lang: this.lang, 'aria-live': 'polite' }, this[`$${this.view.name}`]()));
    if (focusKey) this.el.querySelector(`[data-k="${focusKey}"]`)?.focus();
  }

  #button(label, onclick, look = '', key = label) { return h('button', { type: 'button', class: `btn ${look}`, 'data-k': key, onclick }, this.t(label)); }
  #back() { return this.#button('back', () => this.go('home'), 'plain'); }
  #banner(kind, key, values) { return h('div', { class: `banner ${kind}` }, this.t(key, values)); }

  $welcome() {
    const problem = this.frame ? null : new URLSearchParams(location.search).get('problem');
    return h('div', { class: 'body welcome' }, h('h1', {}, this.t('welcome')), h('p', {}, this.t('welcomeNote')),
      this.view.offline && h('p', { class: 'alert' }, this.t('offline')),
      problem && h('p', { class: 'alert' }, this.t(problem === 'basic-account' ? 'basic' : 'problem')),
      this.info.identity === 'oidc' ? h('a', { class: 'btn big', href: `/auth/login?lang=${this.lang}` }, this.t('signIn'))
        : ['+971500000042', '+971500000077'].map((phone, i) => h('button', { class: 'btn line', onclick: async () => { await this.client.call('demoResidentSignIn', { phone }); await this.load(); } }, ['Demo: Mariam', 'Demo: Omar'][i])),
      h('p', { class: 'hint' }, this.t('privacy')));
  }

  $home() {
    const { warnings, relatives, devices, requests } = this.data;
    if (requests.length) return this.#request(requests[0], devices);
    const waiting = devices.length && devices.every((d) => d.activeFrom > Date.now());
    return h('div', { class: 'body' },
      this.view.error && h('p', { class: 'alert' }, this.t(this.view.error)),
      warnings.map((w) => h('p', { class: 'alert' }, this.t('warn', { org: this.text(this.catalog.orgs[w.org]) }))),
      this.#button('check', () => this.check(), 'big'),
      h('p', { class: 'hint' }, this.t('checkHint')),
      relatives.length > 0 && h('div', { class: 'rule' }, h('p', {}, this.t('relatives')),
        relatives.map((r) => h('button', { class: 'btn line', 'data-k': r.linkId, onclick: () => this.go('askForm', { relative: r }) }, this.t('checkName', { name: r.name })))),
      h('div', { class: 'rule' }, devices.length
        ? h('p', { class: 'hint' }, waiting ? this.t('notYet', { time: clock(Math.min(...devices.map((d) => d.activeFrom))) }) : this.t('ready'))
        : [h('p', { class: 'hint' }, this.t('setup')),
          (this.canPasskey || !this.info.demo) && this.#button('setupReal', () => this.setUp(true), 'line'),
          this.info.demo && this.#button('setupDemo', () => this.setUp(false), 'line')]),
      !this.frame && this.#button('account', () => this.go('account'), 'plain'));
  }

  $checking() { return h('div', { class: 'body' }, h('p', { class: 'hint' }, this.t('checking'))); }

  $verified() {
    return [this.#banner('ok', 'verified'), h('div', { class: 'body' },
      this.view.result.records.map((r) => {
        const org = this.catalog.orgs[r.org];
        return h('dl', {}, h('dt', {}, this.t('callingNow')), h('dd', {}, [org, org.departments[r.department]].map((x) => this.text(x)).join(this.lang === 'ar' ? '، ' : ', ')),
          h('dt', {}, this.t('reason')), h('dd', {}, this.text(org.reasons[r.reason])));
      }),
      h('p', { class: 'strong' }, this.t('match')), h('p', { class: 'hint' }, this.t('otp')), this.#back())];
  }

  $notVerified() {
    const offline = this.view.result.code === 'offline';
    const number = this.catalog.orgs[this.incoming?.org]?.hotline ?? this.catalog.mainHotline;
    return [this.#banner('no', 'notVerified'), h('div', { class: 'body' },
      h('p', {}, this.t(offline ? 'offline' : 'noRecord')), h('p', { class: 'strong' }, this.t('hangUp', { number })), h('p', { class: 'hint' }, this.t('object')),
      !offline && this.#button('report', () => (this.incoming ? this.report(this.incoming.org, this.incoming.channel) : this.go('claimed'))),
      !offline && h('p', { class: 'hint' }, this.t('reportNote')), this.#back())];
  }

  $claimed() {
    const choices = (list) => Object.entries(list).map(([id, v]) => h('option', { value: id }, this.text(v)));
    const org = h('select', {}, choices(this.catalog.orgs)), channel = h('select', {}, choices(this.catalog.channels));
    return h('form', { class: 'body', onsubmit: (e) => { e.preventDefault(); this.report(org.value, channel.value).catch(() => this.go('home', { error: 'failed' })); } },
      h('label', {}, h('span', {}, this.t('claimed')), org), h('label', {}, h('span', {}, this.t('how')), channel),
      h('button', { class: 'btn' }, this.t('send')), h('p', { class: 'hint' }, this.t('reportNote')), this.#back());
  }

  $thanks() { return h('div', { class: 'body' }, h('p', { class: 'strong' }, this.t('thanks')), this.#back()); }
  $answered() { return h('div', { class: 'body' }, h('p', { class: 'strong' }, this.t('answered')), this.#back()); }

  $askForm() {
    const { relative, error } = this.view, { name } = relative;
    const ready = this.data.relatives.find((r) => r.linkId === relative.linkId)?.ready;
    const input = h('input', { type: 'number', min: 1, step: 1, inputmode: 'numeric', required: true, value: this.frame ? '10000' : '', 'data-k': 'amount' });
    return h('form', { class: 'body', onsubmit: (e) => { e.preventDefault(); this.ask(relative, Number(input.value)); } },
      h('p', { class: 'strong' }, this.t('isIt', { name })),
      ready ? [h('label', {}, h('span', { class: 'hint' }, this.t('amount')), input), error && h('p', { class: 'alert' }, error),
        h('button', { class: 'btn' }, this.t('ask'))] : h('p', { class: 'alert' }, this.t('notReady', { name })), this.#back());
  }

  $waiting() {
    return [this.#banner('wait', 'waiting'), h('div', { class: 'body' }, h('p', { class: 'strong' }, this.t('waitNote')),
      h('p', { class: 'hint' }, `AED ${money(this.view.amount)}`), !this.frame && h('p', {}, this.t('askOpen', { name: this.view.relative.name })))];
  }

  $answer() {
    const { status, relative: { name }, amount, method } = this.view;
    const [kind, title, note] = { approved: ['ok', 'approved', 'approvedNote'], denied: ['no', 'denied', 'deniedNote'], 'no-answer': ['no', 'noAnswer', 'noAnswerNote'] }[status];
    return [this.#banner(kind, title, { name }), h('div', { class: 'body' },
      h('p', { class: 'strong' }, this.t(note, { name, amount: money(amount) })), method && h('p', { class: 'hint' }, this.t(method)), this.#back())];
  }

  #request(r, devices) {
    return h('div', { class: 'body request' }, this.view.error && h('p', { class: 'alert' }, this.t('failed')),
      h('p', { class: 'question' }, this.t('incoming', { name: r.from, amount: money(r.amount) })),
      this.#button('no', () => this.answer(r, false), 'no'),
      devices.some((d) => d.activeFrom <= Date.now()) && this.#button('yes', () => this.answer(r, true), 'ok'));
  }

  $account() {
    const { code, error, erase } = this.view;
    const input = h('input', { autocomplete: 'off', autocapitalize: 'characters', maxlength: 12, required: true });
    const act = (work) => async () => { try { await work(); } catch (e) { this.go('account', { error: e.message }); } };
    return h('div', { class: 'body' }, h('h1', {}, this.t('family')), h('p', { class: 'hint' }, this.t('familyNote')),
      error && h('p', { class: 'alert' }, error),
      this.data.relatives.map((r) => h('div', { class: 'row' }, h('span', { class: 'strong' }, r.name),
        h('button', { class: 'btn small', onclick: act(async () => { await this.api('removeRelative', { linkId: r.linkId }); await this.refresh(); this.go('account'); }) }, this.t('remove')))),
      code ? [h('p', { class: 'code', dir: 'ltr' }, code), h('p', { class: 'hint' }, this.t('codeNote'))]
        : this.#button('makeCode', act(async () => this.go('account', { code: (await this.api('createFamilyCode')).code })), 'line'),
      h('form', { class: 'inline', onsubmit: (e) => { e.preventDefault(); act(async () => { await this.api('useFamilyCode', { code: input.value }); await this.refresh(); this.go('account'); })(); } },
        h('label', {}, h('span', {}, this.t('haveCode')), input), h('button', { class: 'btn' }, this.t('link'))),
      h('div', { class: 'rule' }, this.#button('signOut', () => this.leave('residentSignOut'), 'line'),
        erase ? [h('p', { class: 'alert' }, this.t('eraseSure')), this.#button('eraseYes', () => this.leave('deleteMyData'), 'no')]
          : this.#button('erase', () => this.go('account', { erase: true }), 'plain')), this.#back());
  }
}
