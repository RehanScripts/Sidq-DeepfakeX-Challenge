import { createDemoService, DEMO } from '../core/demo.js';
import { MemoryStore } from '../core/store.js';
import { createVault } from '../core/vault.js';
import { DEMO_CATALOG } from '../core/catalog.js';
import { SidqService } from '../core/service.js';
import { createKeyPair, exportPublicKey, importPublicKey, sha256, toBase64Url, utf8 } from '../core/crypto.js';

export const ORIGIN = 'http://localhost:3000';
export const RP_ID = 'localhost';
export const [MOTHER, SON, STRANGER] = DEMO.residents.map((r) => r.phone);
export const MIN = 60_000;
export const call = (phone = MOTHER) => ({ phone, reason: 'accident-report', channel: 'phone' });
export const code = (expected) => (e) => e.code === expected;
export const publicKeys = async (service) => Object.fromEntries(await Promise.all(service.info().keys.map(async (k) => [k.kid, await importPublicKey(k.publicKey)])));

export const newClock = () => ({ t: Date.UTC(2026, 11, 29, 8), pass(ms) { this.t += ms; } });

// Signs in the demo people and returns one function per person: officer('registerCall', {...}).
export async function setup(config, store = new MemoryStore()) {
  const clock = newClock();
  const service = await createDemoService({ origin: ORIGIN, rpId: RP_ID, now: () => clock.t, config, store });
  const as = async (method, params) => {
    const { token } = await service.handle(method, params);
    return Object.assign((m, p) => service.handle(m, p, token), { token });
  };
  const [officer, supervisor, admin] = await Promise.all(DEMO.staff.map((s) => as('demoStaffSignIn', { staffId: s.id })));
  const [mother, son] = await Promise.all([MOTHER, SON].map((phone) => as('demoResidentSignIn', { phone })));
  return { service, clock, store, officer, supervisor, admin, mother, son, as };
}

// The real thing: no demo accounts, no demo keys.
export async function setupProduction(store = new MemoryStore(), masterKey = new Uint8Array(32).fill(7)) {
  const clock = newClock();
  const service = await SidqService.create({ store, vault: await createVault(masterKey), catalog: DEMO_CATALOG, origin: ORIGIN, rpId: RP_ID, now: () => clock.t });
  return { service, clock, store };
}

// A software stand-in for a fingerprint reader. It produces the same bytes a real passkey does.
export async function fakePasskey(credentialId = 'credential-1') {
  const keys = await createKeyPair();
  const int = (b) => { let i = 0; while (i < 31 && b[i] === 0) i++; b = b.slice(i); return [0x02, b.length + (b[0] >> 7), ...(b[0] >> 7 ? [0] : []), ...b]; };
  return {
    type: 'passkey', credentialId, publicKey: await exportPublicKey(keys.publicKey),
    async approve(challenge, { origin = ORIGIN, rpId = RP_ID, flags = 0x05, type = 'webauthn.get' } = {}) {
      const client = utf8(JSON.stringify({ type, challenge, origin }));
      const auth = new Uint8Array([...(await sha256(rpId)), flags, 0, 0, 0, 1]);
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey, new Uint8Array([...auth, ...(await sha256(client))])));
      const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
      return { credentialId, challenge, clientDataJSON: toBase64Url(client), authenticatorData: toBase64Url(auth), signature: toBase64Url(new Uint8Array([0x30, body.length, ...body])) };
    },
  };
}
