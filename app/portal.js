// The staff portal: sign-in, navigation, and one screen per task.
import { Client, HAS_SERVER, info, startLocal } from './api.js';
import { fill, h } from './dom.js';
import * as device from './device.js';
import { translator } from './portal-text.js';
import { views } from './portal-views.js';
import { DEMO } from '../core/demo.js';

const NAV = {
  officer: ['call'],
  supervisor: ['overview', 'call', 'live', 'alerts', 'people', 'audit'],
  admin: ['people', 'systems', 'audit'],
};

class Portal {
  root = document.getElementById('app');
  client = new Client({ cookie: true });

  async start() {
    try { this.lang = localStorage.getItem('sidq-lang') ?? 'en'; } catch { this.lang = 'en'; }
    await startLocal({ sample: true, config: { autoPublishAlerts: false } });
    this.info = await info();
    await this.enter();
    // Keeps lists fresh, but never redraws while someone is typing.
    setInterval(() => { if (this.me && this.live && document.visibilityState === 'visible' && !this.busy()) this.show(this.page, true); }, 5000);
  }

  busy() { return Boolean(this.main?.querySelector('[data-hold]')) || ['INPUT', 'SELECT'].includes(document.activeElement?.tagName); }
  get t() { return translator(this.lang); }
  text(entry) { return entry?.[this.lang] ?? ''; }
  get org() { return this.info.catalog.orgs[this.me.org]; }
  time(ms, date = false) {
    return ms ? new Date(ms).toLocaleString(this.lang === 'ar' ? 'ar-AE-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, ...(date && { day: 'numeric', month: 'short' }) }) : this.t('never');
  }

  async api(method, params) {
    try { return await this.client.call(method, params); } catch (e) {
      if (e.code === 'signed-out' && this.me) { this.me = null; this.signIn(e.message); }
      throw e;
    }
  }

  async enter() {
    this.me = await this.client.call('staffMe').catch(() => null);
    if (!this.me) return this.signIn();
    const pages = NAV[this.me.role], wanted = location.hash.slice(1);
    return this.show(pages.includes(wanted) ? wanted : pages[0]);
  }

  setLang() {
    this.lang = this.lang === 'en' ? 'ar' : 'en';
    try { localStorage.setItem('sidq-lang', this.lang); } catch { /* private window */ }
    return this.me ? this.show(this.page) : this.signIn();
  }

  frame(...content) {
    Object.assign(document.documentElement, { lang: this.lang, dir: this.lang === 'ar' ? 'rtl' : 'ltr' });
    fill(this.root, ...content);
  }

  langButton() { return h('button', { class: 'lang', onclick: () => this.setLang(), lang: this.lang === 'en' ? 'ar' : 'en' }, this.lang === 'en' ? 'العربية' : 'English'); }
  brand() { return h('div', { class: 'brand' }, 'Sidq ', h('span', { lang: 'ar' }, 'صدق')); }

  signIn(message = null, setup = false) {
    const t = this.t;
    if (this.info.demo) {
      return this.frame(h('div', { class: 'gate' }, h('div', { class: 'gate-top' }, this.brand(), this.langButton()), h('h1', {}, t('demoTitle')), h('p', { class: 'muted' }, t('demoNote')),
        DEMO.staff.map((s) => h('button', { class: 'role', onclick: async () => { await this.client.call('demoStaffSignIn', { staffId: s.id }); await this.enter(); } }, h('b', {}, t(s.role)), h('span', {}, t(`${s.role}Note`))))));
    }
    const id = h('input', { autocomplete: 'username', required: true, autocapitalize: 'characters', spellcheck: 'false' });
    const code = h('input', { autocomplete: 'off', required: true, autocapitalize: 'characters', spellcheck: 'false' });
    const submit = async (e) => {
      e.preventDefault();
      const staffId = id.value.trim();
      try {
        if (setup) await this.client.call('staffEnrol', { staffId, setupCode: code.value, passkey: await device.createPasskey(staffId) });
        else {
          const { challenge, passkeys } = await this.client.call('staffBegin', { staffId });
          await this.client.call('staffSignIn', { staffId, proof: await device.sign(passkeys, challenge) });
        }
        await this.enter();
      } catch (err) { this.signIn(err.code && typeof err.code === 'string' ? err.message : t('passkeyFailed'), setup); }
    };
    return this.frame(h('div', { class: 'gate' }, h('div', { class: 'gate-top' }, this.brand(), this.langButton()), h('h1', {}, t(setup ? 'setupTitle' : 'portal')), h('p', { class: 'muted' }, t('signInNote')),
      message && h('p', { class: 'alert', role: 'alert' }, message),
      h('form', { onsubmit: submit }, h('label', { class: 'field' }, h('span', {}, t('staffId')), id), setup && h('label', { class: 'field' }, h('span', {}, t('setupCode')), code),
        h('button', { class: 'btn' }, t(setup ? 'setupGo' : 'signIn'))),
      h('button', { class: 'btn plain', onclick: () => this.signIn(null, !setup) }, t(setup ? 'haveAccount' : 'firstTime'))));
  }

  async show(page, quiet = false, state = {}) {
    if (!quiet) { this.page = page; history.replaceState(null, '', `#${page}`); this.state = state; }
    let content;
    try { content = await views[page].call(this, this); } catch (e) {
      if (!this.me) return;
      if (quiet) return;
      content = h('p', { class: 'alert' }, this.t('error', { m: e.message }));
    }
    if (this.page !== page || (quiet && this.busy())) return;
    if (quiet) { fill(this.main, content); return; }
    this.main = h('main', { tabindex: '-1' }, content);
    this.frame(h('div', { class: 'portal' },
      h('aside', {}, this.brand(), h('p', { class: 'org' }, this.text(this.org)),
        h('nav', { 'aria-label': this.t('portal') }, NAV[this.me.role].map((p) => h('button', { 'aria-current': p === page ? 'page' : null, onclick: () => this.show(p) }, this.t(p)))),
        h('div', { class: 'who' }, h('b', {}, this.me.name), h('span', {}, `${this.t(this.me.role)} · ${this.me.id}`),
          h('div', {}, this.langButton(), h('button', { class: 'lang', onclick: async () => { await this.client.call('staffSignOut').catch(() => {}); this.me = null; this.signIn(); } }, this.t('signOut'))))),
      h('div', { class: 'content' }, this.info.demo && h('p', { class: 'demo-note' }, HAS_SERVER ? 'Demo mode. Made-up data. Not an official service.' : 'Demo in your browser. Made-up data. Not an official service.'), this.main)));
  }

  get live() { return ['call', 'live', 'overview', 'alerts'].includes(this.page); }

  // Runs an action, then redraws the page with its result or its error.
  async act(work) {
    let state;
    try { state = { result: await work() }; } catch (e) { state = { error: e.message }; }
    if (this.me) await this.show(this.page, false, state);
  }
}

await new Portal().start();
