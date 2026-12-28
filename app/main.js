// The guided demo.
import { Client, HAS_SERVER, startLocal } from './api.js';
import { fill, h } from './dom.js';
import { ResidentApp } from './resident.js';
import { Console, Dashboard } from './demo-console.js';
import { createKeyPair } from '../core/crypto.js';
import { createRecord } from '../core/records.js';
import { DEMO } from '../core/demo.js';

const [MARIAM, OMAR, OTHER] = DEMO.residents;
const app = document.getElementById('app');
const OPENING = 'Hello, this is Officer Salem from Dubai Police, Traffic. I am calling about your accident report.';
const DEMAND = 'You must pay AED 3,000 now, or your car will be taken. Read me the code you just received.';
const phoneFor = ({ phone, name }) => new ResidentApp({ phone, title: `${name}’s phone`, frame: true, pollMs: 1200 }).start();

const REASON_TEXT = {
  verified: 'The record is signed by the register, addressed to this resident, and still valid.',
  'no-record': 'The register holds no call to this resident.',
  'bad-signature': 'A record arrived, but its signature does not match. The phone rejected it.',
  'wrong-resident': 'A genuine record arrived, but it belongs to a different resident. The phone rejected it.',
  expired: 'The record is too old.', offline: 'The phone could not reach the register.',
};

const ATTACKS = {
  clone: ['Clone the voice', 'No record exists, however good the clone is.'],
  redirect: ['Clone the voice and steal another resident’s record', 'Swaps in a real record on the network.'],
  edit: ['Clone the voice and edit a stolen record', 'Changes the record so that it names this resident.'],
  forge: ['Clone the voice and sign a fake record', 'Builds a perfect record, signed with the scammer’s own key.'],
};

// The scammer's tricks. Each returns a function that changes what the phone receives.
async function prepareAttack(kind, staff, residentRef) {
  if (kind === 'clone') return null;
  await staff.client.call('registerCall', { phone: OTHER.phone, reason: 'accident-report', channel: 'phone' });
  const other = new Client();
  await other.call('demoResidentSignIn', { phone: OTHER.phone });
  const [stolen] = await other.call('checkCall');
  if (kind === 'redirect') return () => [stolen];
  if (kind === 'edit') return () => [{ ...stolen, record: { ...stolen.record, residentRef } }];
  const { privateKey } = await createKeyPair();
  const fake = await createRecord({ kid: stolen.record.kid, privateKey }, { ...stolen.record, residentRef, now: Date.now(), ttlMs: 600_000 });
  return () => [fake];
}

function speak(text) {
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'en-GB';
  speechSynthesis.speak(u);
}

const heading = (title, text) => h('div', { class: 'intro' }, h('h1', {}, title), h('p', {}, text));

async function officialCall() {
  const phone = await phoneFor(MARIAM), staff = await new Console().start();
  const left = h('div', { class: 'stack' }), said = h('div', { class: 'said', 'aria-live': 'polite' }), why = h('div', { class: 'why', 'aria-live': 'polite' });

  const ring = (lines, info, intercept) => {
    phone.setCall({ org: 'dubai-police', shows: 'Dubai Police', ...info }, intercept);
    fill(said, h('b', {}, 'The caller says'), lines.map((l) => h('p', {}, `“${l}”`)),
      'speechSynthesis' in window && h('button', { class: 'btn small', onclick: () => speak(lines.join(' ')) }, 'Hear it'));
    fill(why, h('b', {}, 'Now tap “Check this call” on the phone.'));
    // On a small screen the phone sits below the form, so bring the call into view.
    if (matchMedia('(max-width: 860px)').matches) said.scrollIntoView({ block: 'start' });
  };
  const clear = () => { phone.setCall(null); fill(said); fill(why); };

  phone.onCheck = ({ code, ms }) => fill(why, h('b', {}, 'What the phone checked'), h('p', {}, REASON_TEXT[code] ?? code),
    h('p', { class: 'muted' }, `Took ${ms < 1 ? 'under 1' : Math.round(ms)} ms on this computer. No audio was analysed.`));
  staff.onRegistered = ({ phone: number, channel }) => {
    if (number === MARIAM.phone) ring([OPENING], { channel });
    else { clear(); fill(why, h('b', {}, 'That call went to a different resident.'), h('p', {}, 'Choose Mariam to ring this phone.')); }
  };
  staff.onEnded = clear;

  const scammer = () => {
    const form = h('form', { class: 'panel danger', onsubmit: async (e) => {
      e.preventDefault();
      const kind = new FormData(form).get('attack');
      await staff.endAll();
      ring([OPENING, DEMAND], { channel: 'phone' }, await prepareAttack(kind, staff, phone.me.residentRef));
    } }, h('h2', {}, 'Scammer'), h('p', { class: 'muted' }, 'Has a perfect copy of the officer’s voice, but no staff account.'),
    Object.entries(ATTACKS).map(([id, [name, note]], i) => h('label', { class: 'choice' },
      h('input', { type: 'radio', name: 'attack', value: id, checked: i === 0 }), h('span', {}, h('b', {}, name), h('br'), note))),
    h('button', { class: 'btn' }, 'Call Mariam'));
    return form;
  };

  const show = (who) => {
    clear();
    fill(left, h('div', { class: 'segment', role: 'group', 'aria-label': 'Who is calling?' },
      [['real', 'Real officer'], ['fake', 'AI clone of the officer']].map(([id, label]) => h('button', { 'aria-pressed': String(id === who), onclick: () => show(id) }, label))),
    who === 'real' ? staff.el : scammer(), said, why);
    if (who === 'real') staff.draw();
  };
  show('real');
  return { parts: [phone, staff], el: h('div', {}, heading('The voice can be copied. The record cannot.',
    'Call Mariam as the real officer, then as an AI clone of him. Check both calls on her phone.'), h('div', { class: 'stage' }, left, phone.el)) };
}

async function familyCall() {
  const mother = await phoneFor(MARIAM), son = await phoneFor(OMAR);
  return { parts: [mother, son], el: h('div', {}, heading('“Mum, I need money.” Is it really him?', 'Sidq asks Omar on his own phone, and shows him the exact amount.'),
    h('ol', { class: 'steps' }, h('li', {}, 'On Omar’s phone, set up confirmation once.'), h('li', {}, 'On Mariam’s phone, tap “Check Omar” and send the amount.'), h('li', {}, 'On Omar’s phone, answer yes or no.')),
    h('div', { class: 'stage even' }, mother.el, son.el)) };
}

async function earlyWarning() {
  const dash = await new Dashboard().start(), phone = await phoneFor(MARIAM);
  return { parts: [dash, phone], el: h('div', {}, heading('Failed checks warn everyone else', 'With consent, a failed check becomes a report. Reports from several residents lead to a warning in every app.'),
    h('div', { class: 'stage' }, dash.el, phone.el)) };
}

const TABS = { official: ['Official call', officialCall], family: ['Family call', familyCall], warning: ['Early warning', earlyWarning] };
let current;

async function open(id) {
  current?.parts.forEach((p) => p.stop());
  current = await TABS[id][1]();
  fill(app,
    h('header', {}, h('div', { class: 'brand' }, 'Sidq ', h('span', { lang: 'ar' }, 'صدق')),
      h('nav', { 'aria-label': 'Demo' }, Object.entries(TABS).map(([key, [label]]) =>
        h('button', { 'aria-current': key === id ? 'page' : null, onclick: () => { history.replaceState(null, '', `#${key}`); open(key); } }, label)),
      h('a', { href: 'staff.html' }, 'Staff portal'))),
    h('main', {}, current.el),
    h('footer', {}, HAS_SERVER ? 'Connected to the Sidq server on this computer.' : 'This demo runs entirely in your browser. Nothing you do here is sent anywhere.'));
}

await startLocal();
await open(Object.hasOwn(TABS, location.hash.slice(1)) ? location.hash.slice(1) : 'official');
