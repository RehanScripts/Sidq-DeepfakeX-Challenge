// One function per portal screen. Each receives the portal and returns what to show.
import { fill, h, options } from './dom.js';
import { barChart } from './chart.js';

const table = (heads, rows, empty) => (rows.length
  ? h('div', { class: 'scroll' }, h('table', {}, h('thead', {}, h('tr', {}, heads.map((x) => h('th', { scope: 'col' }, x)))), h('tbody', {}, rows.map((r) => h('tr', {}, r.map((c) => h('td', {}, c)))))))
  : h('p', { class: 'muted' }, empty));
const tag = (kind, text) => h('span', { class: `tag ${kind}` }, text);
const field = (label, control) => h('label', { class: 'field' }, h('span', {}, label), control);
const small = (label, onclick, look = '') => h('button', { class: `btn small ${look}`, onclick }, label);
const ltr = (text) => h('bdi', { dir: 'ltr' }, text);
const problem = (p) => p.state.error && h('p', { class: 'alert', role: 'alert' }, p.t('error', { m: p.state.error }));
const choices = (list, lang) => Object.fromEntries(Object.entries(list).map(([id, v]) => [id, { en: v[lang] }]));

function callState(p, c) {
  if (c.endedAt) return tag('', p.t('ended'));
  return c.expiresAt > Date.now() ? tag('on', p.t('active')) : tag('', p.t('expired'));
}

// Shows a code or key once. "data-hold" stops the page from refreshing while it is visible.
function once(p, title, value, note) {
  const copy = h('button', { class: 'btn small', onclick: async () => { await navigator.clipboard.writeText(value).catch(() => {}); copy.textContent = p.t('copied'); } }, p.t('copy'));
  return h('div', { class: 'once', 'data-hold': true, role: 'status' }, h('h2', {}, title), h('div', { class: 'row' }, h('code', { dir: 'ltr' }, value), copy), h('p', {}, note));
}

export const views = {
  async call(p) {
    const { t, lang } = p, calls = await p.api('myCalls'), current = calls.find((c) => !c.endedAt && c.expiresAt > Date.now());
    const phone = h('input', { type: 'tel', dir: 'ltr', inputmode: 'tel', autocomplete: 'off', required: true, placeholder: '050 123 4567' });
    const radios = (name, list) => Object.entries(list).map(([id, v], i) => h('label', { class: 'pick' }, h('input', { type: 'radio', name, value: id, checked: i === 0 }), h('span', {}, p.text(v))));
    const form = h('form', { class: 'callform', onsubmit: (e) => { e.preventDefault(); const f = new FormData(form); p.act(() => p.api('registerCall', { phone: phone.value, reason: f.get('reason'), channel: f.get('channel') })); } },
      field(t('phone'), phone),
      h('fieldset', {}, h('legend', {}, t('reason')), radios('reason', p.org.reasons)),
      h('fieldset', { class: 'across' }, h('legend', {}, t('channel')), radios('channel', p.info.catalog.channels)),
      h('button', { class: 'btn' }, t('register')));
    return [h('h1', {}, t('call')), problem(p),
      current ? h('section', { class: 'ready', role: 'status' }, h('h2', {}, t('registered')),
        h('p', { class: 'big' }, ltr(current.masked), ' · ', p.text(p.org.reasons[current.reason])), h('p', {}, t('registeredNote', { time: p.time(current.expiresAt) })),
        h('button', { class: 'btn', onclick: () => p.act(() => p.api('endCall', { callId: current.id })) }, t('finished'))) : form,
      h('h2', {}, t('recent')),
      table([t('time'), t('number'), t('reason'), t('state'), t('checked')], calls.map((c) => [p.time(c.issuedAt), ltr(c.masked), p.text(p.org.reasons[c.reason]), callState(p, c), c.checked ? t('yes') : t(c.endedAt || c.expiresAt <= Date.now() ? 'never2' : 'no')]), t('none'))];
  },

  async live(p) {
    const { t } = p, calls = await p.api('orgCalls');
    return [h('h1', {}, t('live')), h('p', { class: 'muted lead' }, t('liveNote')), problem(p),
      table([t('time'), t('number'), t('reason'), t('department'), t('by'), t('checked'), ''], calls.map((c) => [p.time(c.issuedAt), ltr(c.masked), p.text(p.org.reasons[c.reason]), p.text(p.org.departments[c.department]), ltr(c.staffId), c.checked ? t('yes') : t('no'),
        small(t('end'), () => p.act(() => p.api('endCall', { callId: c.id })))]), t('none'))];
  },

  async overview(p) {
    const { t } = p, o = await p.api('overview');
    const share = (s) => (s.calls ? t('of', { a: s.checked, b: s.calls, p: Math.round((s.checked / s.calls) * 100) }) : '0');
    const rows = [['calls', (s) => s.calls], ['bySystem', (s) => s.fromSystems], ['checkedShare', share], ['median', (s) => (s.medianSeconds === null ? '–' : t('seconds', { n: s.medianSeconds }))], ['reports', (s) => s.reports]];
    const label = t('chart', { org: p.text(p.org) });
    return [h('h1', {}, t('overview')),
      o.waitingAlerts > 0 && h('div', { class: 'alert row' }, h('b', {}, t('review')), small(t('open'), () => p.show('alerts'))),
      h('div', { class: 'scroll' }, h('table', { class: 'numbers' }, h('thead', {}, h('tr', {}, h('th', {}), h('th', { scope: 'col' }, t('day')), h('th', { scope: 'col' }, t('week')))),
        h('tbody', {}, rows.map(([key, value]) => h('tr', {}, h('th', { scope: 'row' }, t(key)), h('td', {}, value(o.day)), h('td', {}, value(o.week))))))),
      h('h2', {}, label), h('div', { dir: 'ltr' }, barChart(o.buckets, label, (ms) => p.time(ms)))];
  },

  async alerts(p) {
    const { t } = p, list = await p.api('alerts'), org = p.text(p.org), { threshold } = await p.api('overview');
    const decide = (id, decision) => () => p.act(() => p.api('decideAlert', { id, decision }));
    const warning = p.lang === 'ar' ? `وردت اليوم بلاغات عن مكالمات مزيفة باسم ${org}. تحقق قبل أن تتصرف.` : `Fake ${org} calls are being reported today. Check before you act.`;
    const open = list.filter((a) => ['suggested', 'published'].includes(a.state)), past = list.filter((a) => !open.includes(a));
    return [h('h1', {}, t('alerts')), h('p', { class: 'muted lead' }, t('alertsNote', { n: threshold })), problem(p),
      open.length ? open.map((a) => h('section', { class: 'case' }, h('div', { class: 'row' }, h('h2', {}, t('suggestedTitle', { n: a.residents, org })), tag(a.state === 'published' ? 'on' : 'wait', t(a.state))),
        h('p', { class: 'muted' }, p.time(a.openedAt, true)), h('p', {}, t('willSee')), h('blockquote', {}, warning),
        h('div', { class: 'actions' }, a.state === 'suggested' ? [h('button', { class: 'btn', onclick: decide(a.id, 'publish') }, t('publish')), h('button', { class: 'btn line', onclick: decide(a.id, 'dismiss') }, t('dismiss'))]
          : h('button', { class: 'btn line', onclick: decide(a.id, 'end') }, t('stop'))))) : h('p', { class: 'calm' }, t('none')),
      past.length > 0 && [h('h2', {}, t('history')), table([t('time'), t('residents'), t('state'), t('decidedBy')], past.map((a) => [p.time(a.openedAt, true), String(a.residents), t(a.state), ltr(a.decidedBy ?? '')]), '')]];
  },

  async people(p) {
    const { t, lang } = p, list = await p.api('listStaff'), admin = p.me.role === 'admin', issued = p.state.result?.setupCode && p.state.result;
    const id = h('input', { required: true, maxlength: 32, dir: 'ltr', autocomplete: 'off' }), name = h('input', { required: true, maxlength: 80, autocomplete: 'off' });
    const role = h('select', {}, ['officer', 'supervisor', 'admin'].map((r) => h('option', { value: r }, t(r)))), department = h('select', {}, options(choices(p.org.departments, lang)));
    const setStatus = (s, status) => () => p.act(() => p.api('setStaffStatus', { id: s.id, status }));
    return [h('h1', {}, t('people')), h('p', { class: 'muted lead' }, t('suspendNote')), problem(p),
      issued && once(p, t('codeTitle', { id: issued.id }), issued.setupCode, t('codeNote', { time: p.time(issued.validUntil, true) })),
      table([t('staffId'), t('name'), t('role'), t('department'), t('state'), t('lastSeen'), ''], list.map((s) => [ltr(s.id), s.name, t(s.role), p.text(p.org.departments[s.department]),
        tag({ active: 'on', suspended: 'off' }[s.status] ?? 'wait', t(s.status)), p.time(s.lastSeenAt, true),
        s.id !== p.me.id && h('div', { class: 'actions' }, s.status === 'active' && small(t('suspend'), setStatus(s, 'suspended')), s.status === 'suspended' && small(t('restore'), setStatus(s, 'active')),
          admin && small(t('reset'), () => p.act(() => p.api('renewInvite', { id: s.id }))))]), t('none')),
      admin && [h('h2', {}, t('addPerson')), h('form', { class: 'addform', onsubmit: (e) => { e.preventDefault(); p.act(() => p.api('inviteStaff', { id: id.value.trim(), name: name.value, role: role.value, department: department.value })); } },
        field(t('staffId'), id), field(t('name'), name), field(t('role'), role), field(t('department'), department), h('button', { class: 'btn' }, t('add')))]];
  },

  async systems(p) {
    const { t, lang } = p, list = await p.api('listIntegrations'), made = p.state.result?.secret && p.state.result;
    const name = h('input', { required: true, maxlength: 80, autocomplete: 'off' }), department = h('select', {}, options(choices(p.org.departments, lang)));
    return [h('h1', {}, t('systems')), h('p', { class: 'muted lead' }, t('systemsNote')), problem(p),
      made && once(p, t('secretTitle', { name: list.find((i) => i.id === made.id)?.name ?? '' }), made.secret, t('secretNote')),
      table([t('systemName'), t('department'), t('state'), t('lastUsed'), ''], list.map((i) => [i.name, p.text(p.org.departments[i.department]), tag(i.status === 'active' ? 'on' : 'off', t(i.status)), p.time(i.lastUsedAt, true),
        i.status === 'active' && small(t('revoke'), () => p.act(() => p.api('revokeIntegration', { id: i.id })))]), t('none')),
      h('h2', {}, t('addSystem')), h('form', { class: 'addform', onsubmit: (e) => { e.preventDefault(); p.act(() => p.api('createIntegration', { name: name.value, department: department.value })); } },
        field(t('systemName'), name), field(t('department'), department), h('button', { class: 'btn' }, t('add')))];
  },

  async audit(p) {
    const { t } = p, { entries, chain } = await p.api('auditTrail');
    const list = h('div', {}), all = [...entries];
    const draw = () => fill(list, table([t('time'), t('who'), t('what'), t('target')], all.map((e) => [p.time(e.at, true), ltr(e.actor), t(`a:${e.action}`), ltr(e.target ?? '')]), t('none')),
      all.length && all.length % 50 === 0 && h('button', { class: 'btn line', onclick: async () => { const more = await p.api('auditTrail', { before: all.at(-1).n }); all.push(...more.entries); draw(); } }, t('older')));
    draw();
    return [h('h1', {}, t('audit')), h('p', { class: chain.intact ? 'calm' : 'alert' }, chain.intact ? t('intact', { n: chain.entries }) : t('broken', { n: chain.brokenAt })), list];
  },
};
