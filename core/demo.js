// Made-up people for the demo. The PINs are public on purpose: never reuse them.

import { SidqService } from './service.js';

export const DEMO = {
  staff: [
    { id: 'DP-1042', name: 'Officer Salem', pin: '481516', org: 'dubai-police', department: 'traffic' },
    { id: 'BK-2001', name: 'Agent Lina', pin: '234223', org: 'demo-bank', department: 'cards' },
  ],
  residents: [
    { phone: '+971500000042', name: 'Mariam' },
    { phone: '+971500000077', name: 'Omar' },
    { phone: '+971500000099', name: 'Another resident' },
  ],
};

export async function createDemoService(options) {
  const service = await SidqService.create({ ...options, demo: true });
  for (const s of DEMO.staff) await service.addStaff(s);
  const [mother, son] = [await service.addResident(DEMO.residents[0]), await service.addResident(DEMO.residents[1])];
  await service.addResident(DEMO.residents[2]);
  service.linkRelatives(mother, { en: 'Omar', ar: 'عمر' }, son, { en: 'your mother', ar: 'والدتك' });
  return service;
}
