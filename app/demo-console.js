// Simplified officer console and dashboard for the guided demo.
import { Client } from './api.js';
import { barChart } from './chart.js';
import { clock, field, fill, h, options } from './dom.js';
import { DEMO_CATALOG } from '../core/catalog.js';
import { DEMO } from '../core/demo.js';

const ORG = 'dubai-police', { orgs, channels } = DEMO_CATALOG, police = orgs[ORG];

export class Console {
  client = new Client();
  el = h('section', { class: 'panel' });
  onRegistered = () => {};
  onEnded = () => {};

  async start() {
    await this.client.call('demoStaffSignIn', { staffId: DEMO.staff[0].id });
    const phone = h('select', {}, DEMO.residents.map((r) => h('option', { value: r.phone }, `${r.name}, ${r.phone}`)));
    const reason = h('select', {}, options(police.reasons)), channel = h('select', {}, options(channels));
    const message = h('p', { class: 'alert', hidden: true });
    this.list = h('ul', { class: 'calls' });
    const submit = async (e) => {
      e.preventDefault();
      message.hidden = true;
      try {
        const body = { phone: phone.value, reason: reason.value, channel: channel.value };
        await this.client.call('registerCall', body);
        await this.draw();
        this.onRegistered(body);
      } catch (err) { message.hidden = false; message.textContent = err.message; }
    };
    fill(this.el, h('h2', {}, 'Officer’s console'), h('p', { class: 'muted' }, `${DEMO.staff[0].name}. ${police.en}, ${police.departments.traffic.en}.`),
      h('form', { onsubmit: submit }, field('Resident', phone), field('Reason', reason), field('Channel', channel), message, h('button', { class: 'btn' }, 'Register and call')),
      h('h3', {}, 'Active records'), this.list);
    await this.draw();
    this.timer = setInterval(() => this.draw().catch(() => {}), 5000);
    return this;
  }

  stop() { clearInterval(this.timer); }
  async active() { return (await this.client.call('myCalls')).filter((c) => !c.endedAt && c.expiresAt > Date.now()); }
  async endAll() { for (const c of await this.active()) await this.client.call('endCall', { callId: c.id }); }

  async draw() {
    const calls = await this.active();
    fill(this.list, calls.length ? calls.map((c) => h('li', {}, h('span', {}, h('b', {}, c.masked), h('br'), `${police.reasons[c.reason].en}. Valid until ${clock(c.expiresAt)}.`),
      h('button', { class: 'btn small', onclick: async () => { await this.client.call('endCall', { callId: c.id }); await this.draw(); this.onEnded(); } }, 'End'))) : h('li', { class: 'muted' }, 'None'));
  }
}

export class Dashboard {
  client = new Client();
  el = h('section', { class: 'panel' });

  async start() {
    await this.client.call('demoStaffSignIn', { staffId: DEMO.staff[1].id });
    await this.draw();
    this.timer = setInterval(() => this.draw().catch(() => {}), 3000);
    return this;
  }

  stop() { clearInterval(this.timer); }

  async draw() {
    const [o, alerts] = await Promise.all([this.client.call('overview'), this.client.call('alerts')]);
    const on = alerts.find((a) => a.state === 'published');
    const key = JSON.stringify([o.buckets, on]);
    if (key === this.last) return;
    this.last = key;
    fill(this.el, h('h2', {}, 'Early warning'), h('p', { class: 'muted' }, `Failed checks where the caller claimed to be ${police.en}. Last two hours, every 10 minutes.`),
      barChart(o.buckets, 'Failed checks in the last two hours', clock),
      on ? h('p', { class: 'alert' }, h('b', {}, 'Alert is on. '), `${on.residents} residents reported a fake ${police.en} call within an hour. Every resident’s app now shows a warning.`)
        : h('p', { class: 'calm' }, `No alert. It turns on when ${o.threshold} different residents report within an hour.`),
      h('p', { class: 'hint' }, 'In a real installation, a supervisor reviews each alert before the public sees it.'),
      h('button', { class: 'btn line', onclick: async () => { await this.client.call('seedDemoReports', { org: ORG }); await this.draw(); } }, 'Add 11 made-up reports'));
  }
}
