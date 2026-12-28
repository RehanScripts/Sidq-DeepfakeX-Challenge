// Made-up people for the demo. None of this is loaded in production.

import { MemoryStore } from './store.js';
import { createVault } from './vault.js';
import { DEMO_CATALOG } from './catalog.js';
import { SidqService } from './service.js';

export const DEMO = {
  staff: [
    { id: 'DP-1042', name: 'Officer Salem', org: 'dubai-police', department: 'traffic', role: 'officer' },
    { id: 'DP-0310', name: 'Captain Noura', org: 'dubai-police', department: 'traffic', role: 'supervisor' },
    { id: 'DP-0001', name: 'Admin Khalid', org: 'dubai-police', department: 'ecrime', role: 'admin' },
  ],
  residents: [
    { phone: '+971500000042', name: 'Mariam' },
    { phone: '+971500000077', name: 'Omar' },
    { phone: '+971500000099', name: 'Another resident' },
  ],
};

export async function createDemoService({ store = new MemoryStore(), config, sample = false, ...options }) {
  let shift = 0;
  const service = await SidqService.create({ store, vault: await createVault(crypto.getRandomValues(new Uint8Array(32))),
    catalog: DEMO_CATALOG, demo: true, config: { autoPublishAlerts: true, alertMs: 3_600_000, ...config },
    now: () => Date.now() + shift, ...options });
  for (const s of DEMO.staff) store.insert('staff', { ...s, status: 'active', createdAt: service.now() });
  const refs = [];
  for (const { phone, name } of DEMO.residents) {
    refs.push(await service.residentRef(phone));
    store.insert('residents', { id: refs.at(-1), name, createdAt: service.now() });
  }
  service.link(refs[0], refs[1]);
  if (sample) await addSampleDay(service, (minutes) => { shift = -minutes * 60_000; });
  return service;
}

// A made-up working day, so that the staff portal is not empty in the demo.
async function addSampleDay(service, goBack) {
  const { orgs } = DEMO_CATALOG, reasons = Object.keys(orgs['dubai-police'].reasons);
  goBack(400);
  const { token: admin } = await service.handle('demoStaffSignIn', { staffId: DEMO.staff[2].id });
  const { secret } = await service.handle('createIntegration', { name: 'Contact centre', department: 'traffic' }, admin);
  await service.handle('inviteStaff', { id: 'DP-1077', name: 'Officer Huda', department: 'lost-found', role: 'officer' }, admin);
  for (let i = 0; i < 26; i++) {
    const at = 390 - i * 14.5, phone = DEMO.residents[i % 3].phone;
    goBack(at);
    const { token: officer } = await service.handle('demoStaffSignIn', { staffId: DEMO.staff[0].id });
    const call = { phone, reason: reasons[(i * 3) % reasons.length], channel: i % 5 === 4 ? 'whatsapp' : 'phone' };
    const { callId } = i % 3 ? await service.registerCallFromSystem(secret, { ...call, agent: `agent-${10 + (i % 4)}`, externalId: `c-${i}` })
      : await service.handle('registerCall', call, officer);
    if (i % 4 !== 1) {
      goBack(at - 0.2 - (i % 6) * 0.15);
      const { token } = await service.handle('demoResidentSignIn', { phone });
      await service.handle('checkCall', {}, token);
    }
    goBack(at - 6);
    if (i % 3) await service.endCallFromSystem(secret, callId); else await service.handle('endCall', { callId }, officer);
  }
  goBack(0);
  await service.seedDemoReports({ org: 'dubai-police' });
}
