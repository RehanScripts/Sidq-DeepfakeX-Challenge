// The staff console, and the police early-warning chart.
import { call } from './api.js';
import { clock, field, fill, h, options } from './dom.js';
import { CHANNELS, ORGS, REASONS } from '../core/catalog.js';
import { DEMO } from '../core/demo.js';

const NS = 'http://www.w3.org/2000/svg';

export class Staff {
  constructor({ autoSignIn = false } = {}) {
    this.autoSignIn = autoSignIn;
    this.onRegistered = () => {};
    this.onEnded = () => {};
    this.el = h('section', { class: 'panel' });
  }

  async start() {
    if (this.autoSignIn) await this.signIn(DEMO.staff[0].id, DEMO.staff[0].pin);
    await this.render();
    this.timer = setInterval(() => this.session && this.drawCalls().catch(() => {}), 5000);
    return this;
  }

  stop() { clearInterval(this.timer); }
  async signIn(staffId, pin) { this.session = await call('staffSignIn', { staffId, pin }); }

  async render(error) {
    if (!this.session) return this.#login(error);
    const { name, org, department } = this.session;
    const phone = h('select', {}, DEMO.residents.map((r) => h('option', { value: r.phone }, `${r.name}, ${r.phone}`)));
    const reasons = Object.fromEntries(Object.entries(REASONS).filter(([id]) => (id === 'card-query') === (org === 'demo-bank')));
    const reason = h('select', {}, options(reasons));
    const channel = h('select', {}, options(CHANNELS));
    const message = h('p', { class: 'alert', hidden: true });
    this.list = h('ul', { class: 'calls' });
    const submit = async (e) => {
      e.preventDefault();
      message.hidden = true;
      try {
        const body = { phone: phone.value, reason: reason.value, channel: channel.value };
        await call('registerCall', body, this.session.token);
        await this.drawCalls();
        this.onRegistered({ ...body, org, staff: name });
      } catch (err) { message.hidden = false; message.textContent = err.message; }
    };
    fill(this.el,
      h('h2', {}, 'Staff console'),
      h('p', { class: 'muted' }, `${name}. ${ORGS[org].en}, ${ORGS[org].departments[department].en}.`),
      h('form', { onsubmit: submit }, field('Resident', phone), field('Reason', reason), field('Channel', channel), message,
        h('button', { class: 'btn' }, 'Register and call')),
      h('h3', {}, 'Active records'), this.list);
    await this.drawCalls();
  }

  async drawCalls() {
    const calls = await call('myCalls', {}, this.session.token);
    if (!this.list) return;
    fill(this.list, ...(calls.length ? calls.map((c) => h('li', {},
      h('span', {}, h('b', {}, c.masked), h('br'), `${REASONS[c.reason].en}. Valid until ${clock(c.expiresAt)}.`),
      h('button', { class: 'btn small', onclick: async () => { await call('endCall', { callId: c.id }, this.session.token); await this.drawCalls(); this.onEnded(); } }, 'End')))
      : [h('li', { class: 'muted' }, 'None')]));
  }

  #login(error) {
    const id = h('input', { value: DEMO.staff[0].id, autocomplete: 'off' });
    const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off' });
    const submit = async (e) => {
      e.preventDefault();
      try { await this.signIn(id.value, pin.value); await this.render(); } catch (err) { await this.render(err.message); }
    };
    fill(this.el, h('h2', {}, 'Staff sign-in'), h('p', { class: 'muted' }, 'Demo accounts are listed in the README.'),
      h('form', { onsubmit: submit }, field('Staff ID', id), field('PIN', pin), error && h('p', { class: 'alert' }, error), h('button', { class: 'btn' }, 'Sign in')));
  }
}

export class Dashboard {
  constructor() { this.el = h('section', { class: 'panel' }); }

  async start() {
    const { id: staffId, pin } = DEMO.staff[0];
    this.session = await call('staffSignIn', { staffId, pin });
    await this.render();
    this.timer = setInterval(() => this.render().catch(() => {}), 3000);
    return this;
  }

  stop() { clearInterval(this.timer); }

  async render() {
    const d = await call('dashboard', {}, this.session.token);
    const key = JSON.stringify(d);
    if (key === this.last) return;
    this.last = key;
    const org = ORGS[d.org].en;
    const total = d.buckets.reduce((n, b) => n + b.count, 0);
    fill(this.el,
      h('h2', {}, 'Early warning'),
      h('p', { class: 'muted' }, `Failed checks where the caller claimed to be ${org}. Last two hours, every 10 minutes.`),
      this.#chart(d.buckets, `${total} reports in the last two hours`),
      d.active ? h('p', { class: 'alert' }, h('b', {}, 'Alert is on. '), `${d.active.residents} residents reported a fake ${org} call in the last hour. Every resident’s app now shows a warning.`)
        : h('p', { class: 'calm' }, `No alert. It turns on when ${d.threshold} different residents report within an hour.`),
      h('button', { class: 'btn line', onclick: async () => { await call('seedDemoReports', { org: d.org, count: 11 }); await this.render(); } }, 'Add 11 made-up reports'));
  }

  #chart(buckets, label) {
    const W = 560, H = 210, base = 172, step = W / buckets.length;
    const max = Math.max(4, ...buckets.map((b) => b.count));
    const node = (tag, attrs, text) => {
      const el = document.createElementNS(NS, tag);
      for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
      if (text != null) el.textContent = text;
      return el;
    };
    const svg = node('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', 'aria-label': label });
    buckets.forEach((b, i) => {
      const x = i * step + 6, w = step - 12, height = (b.count / max) * 140;
      if (b.count) {
        svg.append(node('rect', { x, y: base - height, width: w, height, rx: 3, class: 'bar' }),
          node('text', { x: x + w / 2, y: base - height - 7, 'text-anchor': 'middle', class: 'val' }, b.count));
      }
      if (i % 2 === 0) svg.append(node('text', { x: x + w / 2, y: base + 24, 'text-anchor': 'middle' }, clock(b.from)));
    });
    svg.append(node('line', { x1: 0, x2: W, y1: base, y2: base }));
    return svg;
  }
}
