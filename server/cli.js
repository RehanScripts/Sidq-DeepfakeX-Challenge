// Commands for the person who runs the server:  npm run sidq -- <command>

import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { loadConfig } from './config.js';
import { openService } from './server.js';

const HELP = `Commands
  new-master-key                                     Print a new master key. Store it in a safe place.
  create-admin --id ID --name NAME --org ORG --department DEPT
                                                     Add an administrator and print a setup code.
  reset-admin --id ID                                Give an administrator a new setup code.
  rotate-key                                         Start signing with a new key.
  check-audit                                        Check that the audit log has not been changed.
  backup --to FILE                                   Copy the database while the server runs.`;

const { positionals: [command], values } = parseArgs({ allowPositionals: true,
  options: Object.fromEntries(['id', 'name', 'org', 'department', 'to'].map((k) => [k, { type: 'string' }])) });

const setup = ({ id, setupCode, validUntil }, origin) =>
  console.log(`Staff ID:    ${id}\nSetup code:  ${setupCode}\nValid until: ${new Date(validUntil).toLocaleString('en-GB')}\nOpen:        ${origin}/staff`);

const COMMANDS = {
  'create-admin': async (s, c) => setup(await s.createStaff({ ...values, role: 'admin' }, 'operator'), c.origin),
  'reset-admin': async (s, c) => {
    const staff = s.store.get('staff', values.id ?? '');
    if (staff?.role !== 'admin') throw new Error('No administrator has this staff ID.');
    setup(await s.renewInvite({ id: 'operator', org: staff.org }, { id: staff.id }), c.origin);
  },
  'rotate-key': async (s) => { const kid = await s.keyring.rotate(); await s.audit.add('operator', 'key-rotated', { target: kid }); console.log(`New signing key: ${kid}`); },
  'check-audit': async (s) => { const r = await s.audit.check(); console.log(r.intact ? `The audit log is intact. ${r.entries} entries.\nLatest hash: ${r.latest}` : `The audit log was CHANGED at entry ${r.brokenAt}.`); if (!r.intact) process.exitCode = 1; },
  backup: async (s) => {
    if (!values.to || existsSync(values.to)) throw new Error('Use --to with a file name that does not exist yet.');
    s.store.backup(values.to); await s.audit.add('operator', 'backup-made'); console.log(`Saved ${values.to}. You also need the master key to use it.`);
  },
};

try {
  if (command === 'new-master-key') console.log(randomBytes(32).toString('base64'));
  else if (!COMMANDS[command]) console.log(HELP);
  else {
    const config = loadConfig({ ...process.env, SIDQ_MODE: 'production' });
    const service = await openService(config);
    try { await COMMANDS[command](service, config); } finally { service.store.close(); }
  }
} catch (e) {
  console.error(e.message);
  process.exitCode = 1;
}
