// The resident's app. Shown inside a phone frame in the demo.
import { call } from './api.js';
import { fill, h, money } from './dom.js';
import { translate } from './text.js';
import * as device from './device.js';
import { importPublicKey } from '../core/crypto.js';
import { verifyRecord } from '../core/records.js';
import { ORGS, REASONS } from '../core/catalog.js';

const POLL_MS = 1200;

export class Phone {
  constructor({ phone, title }) {
    this.phoneNumber = phone;
    this.title = title;
    this.lang = 'en';
    this.view = { name: 'home' };
    this.data = { warnings: [], relatives: [], devices: [], requests: [] };
    this.incoming = null;     // the pretend phone call, set by the demo
    this.intercept = null;    // the demo's "attacker on the network"
    this.onCheck = () => {};
    this.el = h('div', { class: 'phone' });
  }

  async start() {
    this.session = await call('residentSignIn', { phone: this.phoneNumber });
    this.key = await importPublicKey(this.session.publicKey);
    this.canPasskey = await device.hasBuiltInPasskey();
    await this.refresh();
    this.render();
    this.timer = setInterval(() => this.refresh().catch(() => {}), POLL_MS);
    return this;
  }

  stop() { clearInterval(this.timer); }
  t(key, values) { return translate(this.lang, key, values); }
  name(label) { return label[this.lang]; }
  api(method, body) { return call(method, body, this.session.token); }
  go(name, extra = {}) { this.view = { name, ...extra }; this.render(); }

  setCall(incoming, intercept = null) {
    this.incoming = incoming;
    this.intercept = intercept;
    this.go('home');
  }

  async refresh() {
    const [warnings, relatives, pending] = await Promise.all([call('warnings'), this.api('relatives'), this.api('pendingRequests')]);
    const next = { warnings, relatives, ...pending };
    const changed = JSON.stringify(next) !== JSON.stringify(this.data);
    this.data = next;
    if (this.view.name === 'waiting') {
      const s = await this.api('requestStatus', { requestId: this.view.requestId });
      if (s.status !== 'waiting') return this.go('answer', { ...this.view, name: 'answer', status: s.status, method: s.method });
    }
    if (changed && this.view.name === 'home') this.render();
  }

  // ---- Actions ----

  async check() {
    this.go('checking');
    const started = performance.now();
    let result;
    try {
      let found = await this.api('checkCall');
      if (this.intercept) found = await this.intercept(found);
      const checked = await Promise.all(found.map(async (signed) => ({
        record: signed.record,
        ...(await verifyRecord(signed, this.key, { residentRef: this.session.residentRef, now: Date.now() })),
      })));
      const good = checked.filter((c) => c.ok);
      result = { ok: good.length > 0, records: good.map((c) => c.record), received: checked.length, code: good.length ? 'verified' : checked[0]?.code ?? 'no-record' };
    } catch {
      result = { ok: false, records: [], received: 0, code: 'offline' };
    }
    result.ms = performance.now() - started;
    this.onCheck(result);
    this.go(result.ok ? 'verified' : 'notVerified', { result });
  }

  async report(claimedOrg) {
    await this.api('reportFailedCheck', { claimedOrg, channel: this.incoming?.channel ?? 'phone', consent: true });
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
      await this.api('enrolDevice', real ? await device.createPasskey(this.session.name) : await device.createDemoKey());
      await this.refresh();
      this.go('home');
    } catch { this.go('home', { error: true }); }
  }

  async answer(request, yes) {
    try {
      const proof = yes ? await device.approve(this.data.devices[0], request.challenge) : undefined;
      await this.api('answerRequest', { requestId: request.id, approve: yes, proof });
      await this.refresh();
      this.go('answered');
    } catch { this.go('home', { error: true }); }
  }

  // ---- Screens ----

  render() {
    const focusKey = this.el.contains(document.activeElement) ? document.activeElement.dataset.k : null;
    const switchLang = () => { this.lang = this.lang === 'en' ? 'ar' : 'en'; this.render(); };
    fill(this.el,
      this.incoming && h('div', { class: 'oncall' }, h('b', {}, 'On a call'), h('span', {}, `Screen shows “${this.incoming.shows}”`)),
      h('div', { class: 'appbar' }, h('span', {}, this.title ?? 'Sidq'),
        h('button', { class: 'lang', onclick: switchLang, 'data-k': 'lang', lang: this.lang === 'en' ? 'ar' : 'en' }, this.lang === 'en' ? 'العربية' : 'English')),
      h('div', { class: 'screen', dir: this.lang === 'ar' ? 'rtl' : 'ltr', lang: this.lang, 'aria-live': 'polite' }, this[`$${this.view.name}`]()),
    );
    if (focusKey) this.el.querySelector(`[data-k="${focusKey}"]`)?.focus();
  }

  #banner(kind, key, values) { return h('div', { class: `banner ${kind}` }, this.t(key, values)); }
  #back() { return h('button', { class: 'btn plain', 'data-k': 'back', onclick: () => this.go('home') }, this.t('back')); }

  $home() {
    const { warnings, relatives, devices, requests } = this.data;
    if (requests.length) return this.#request(requests[0], devices);
    return h('div', { class: 'body' },
      this.view.error && h('p', { class: 'alert' }, this.t('failed')),
      warnings.map((w) => h('p', { class: 'alert' }, this.t('warn', { org: ORGS[w.org][this.lang] }))),
      h('button', { class: 'btn big', 'data-k': 'check', onclick: () => this.check() }, this.t('check')),
      h('p', { class: 'hint' }, this.t('checkHint')),
      relatives.length > 0 && h('div', { class: 'rule' }, h('p', {}, this.t('relatives')),
        relatives.map((r) => h('button', { class: 'btn line', 'data-k': 'rel', onclick: () => this.go('askForm', { relative: r }) }, this.t('checkName', { name: this.name(r.label) })))),
      h('div', { class: 'rule' }, devices.length ? h('p', { class: 'hint' }, this.t('ready')) : [
        h('p', { class: 'hint' }, this.t('setup')),
        this.canPasskey && h('button', { class: 'btn line', 'data-k': 'real', onclick: () => this.setUp(true) }, this.t('setupReal')),
        h('button', { class: 'btn line', 'data-k': 'sim', onclick: () => this.setUp(false) }, this.t('setupDemo'))]));
  }

  $checking() { return h('div', { class: 'body' }, h('p', { class: 'hint' }, this.t('checking'))); }

  $verified() {
    return [this.#banner('ok', 'verified'), h('div', { class: 'body' },
      this.view.result.records.map((r) => h('dl', {},
        h('dt', {}, this.t('callingNow')), h('dd', {}, `${ORGS[r.org][this.lang]}${this.lang === 'ar' ? '، ' : ', '}${ORGS[r.org].departments[r.department][this.lang]}`),
        h('dt', {}, this.t('reason')), h('dd', {}, REASONS[r.reason][this.lang]))),
      h('p', { class: 'strong' }, this.t('match')), h('p', { class: 'hint' }, this.t('otp')), this.#back())];
  }

  $notVerified() {
    const offline = this.view.result.code === 'offline';
    return [this.#banner('no', 'notVerified'), h('div', { class: 'body' },
      h('p', {}, this.t(offline ? 'offline' : 'noRecord')), h('p', { class: 'strong' }, this.t('hangUp')), h('p', { class: 'hint' }, this.t('object')),
      !offline && h('button', { class: 'btn', 'data-k': 'report', onclick: () => (this.incoming ? this.report(this.incoming.org) : this.go('claimed')) }, this.t('report')),
      !offline && h('p', { class: 'hint' }, this.t('reportNote')), this.#back())];
  }

  $claimed() {
    return h('div', { class: 'body' }, h('p', { class: 'strong' }, this.t('claimed')),
      Object.entries(ORGS).map(([id, o]) => h('button', { class: 'btn line', onclick: () => this.report(id) }, o[this.lang])), this.#back());
  }

  $thanks() { return h('div', { class: 'body' }, h('p', { class: 'strong' }, this.t('thanks')), this.#back()); }
  $answered() { return h('div', { class: 'body' }, h('p', { class: 'strong' }, this.t('answered')), this.#back()); }

  $askForm() {
    const { relative, error } = this.view;
    const name = this.name(relative.label);
    const ready = this.data.relatives.find((r) => r.linkId === relative.linkId)?.ready;
    const input = h('input', { type: 'number', min: 1, step: 1, inputmode: 'numeric', value: '10000', 'data-k': 'amount' });
    return h('form', { class: 'body', onsubmit: (e) => { e.preventDefault(); this.ask(relative, Number(input.value)); } },
      h('p', { class: 'strong' }, this.t('isIt', { name })),
      ready ? [h('label', {}, h('span', { class: 'hint' }, this.t('amount')), input), error && h('p', { class: 'alert' }, error),
        h('button', { class: 'btn' }, this.t('ask'))] : h('p', { class: 'alert' }, this.t('notReady', { name })),
      this.#back());
  }

  $waiting() {
    return [this.#banner('wait', 'waiting'), h('div', { class: 'body' }, h('p', { class: 'strong' }, this.t('waitNote')), h('p', { class: 'hint' }, `AED ${money(this.view.amount)}`))];
  }

  $answer() {
    const { status, relative, amount, method } = this.view;
    const name = this.name(relative.label);
    const [kind, title, note] = { approved: ['ok', 'approved', 'approvedNote'], denied: ['no', 'denied', 'deniedNote'], 'no-answer': ['no', 'noAnswer', 'noAnswerNote'] }[status];
    return [this.#banner(kind, title, { name }), h('div', { class: 'body' },
      h('p', { class: 'strong' }, this.t(note, { name, amount: money(amount) })), method && h('p', { class: 'hint' }, this.t(method)), this.#back())];
  }

  #request(r, devices) {
    return h('div', { class: 'body request' },
      this.view.error && h('p', { class: 'alert' }, this.t('failed')),
      h('p', { class: 'question' }, this.t('incoming', { name: this.name(r.from), amount: money(r.amount) })),
      h('button', { class: 'btn no', 'data-k': 'no', onclick: () => this.answer(r, false) }, this.t('no')),
      devices.length > 0 && h('button', { class: 'btn ok', 'data-k': 'yes', onclick: () => this.answer(r, true) }, this.t('yes')));
  }
}
