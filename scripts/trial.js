// Runs the production version on this computer, with a real database and a stand-in
// for UAE PASS:  npm run trial
// Everything is kept in the "trial" folder. Delete that folder to start again.

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createMock } from './mock-uaepass.js';

mkdirSync('trial', { recursive: true, mode: 0o700 });
if (!existsSync('trial/master-key')) writeFileSync('trial/master-key', randomBytes(32).toString('base64'), { mode: 0o600 });
Object.assign(process.env, {
  SIDQ_MODE: 'production', SIDQ_ORIGIN: 'http://localhost:3000', SIDQ_DATABASE: 'trial/sidq.db', SIDQ_CATALOG: 'config/catalog.example.json',
  SIDQ_MASTER_KEY: readFileSync('trial/master-key', 'utf8'), IDENTITY_PROVIDER: 'uaepass-mock', IDENTITY_BASE_URL: 'http://localhost:4000',
  IDENTITY_CLIENT_ID: 'sidq-trial', IDENTITY_CLIENT_SECRET: 'sidq-trial-secret',
});
createMock().listen(4000, '127.0.0.1');
const first = !existsSync('trial/sidq.db');
if (first) {
  console.log('Your first administrator:\n');
  spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/cli.js', 'create-admin', '--id', 'ADMIN-1', '--name', 'First Administrator', '--org', 'example-authority', '--department', 'traffic'], { stdio: 'inherit' });
}
console.log(`\nResident app: http://localhost:3000\nStaff portal: http://localhost:3000/staff\n`);
process.argv[1] = fileURLToPath(new URL('../server/server.js', import.meta.url));
await import('../server/server.js');
