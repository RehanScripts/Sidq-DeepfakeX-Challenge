import { createDemoService, DEMO } from '../core/demo.js';
import { createKeyPair, exportPublicKey, fromBase64Url, sha256, toBase64Url, utf8 } from '../core/crypto.js';

export const ORIGIN = 'http://localhost:3000';
export const RP_ID = 'localhost';
export const [MOTHER, SON, STRANGER] = DEMO.residents.map((r) => r.phone);

export async function setup(config) {
  const clock = { t: Date.UTC(2026, 11, 29, 8), pass(ms) { this.t += ms; } };
  const service = await createDemoService({ origin: ORIGIN, rpId: RP_ID, now: () => clock.t, config });
  const { id: staffId, pin } = DEMO.staff[0];
  const officer = await service.staffSignIn({ staffId, pin });
  const mother = await service.residentSignIn({ phone: MOTHER });
  const son = await service.residentSignIn({ phone: SON });
  return { service, clock, officer, mother, son };
}

export const call = (phone = MOTHER) => ({ phone, reason: 'accident-report', channel: 'phone' });

// A software stand-in for a fingerprint reader. It produces the same bytes a real passkey does.
export async function fakePasskey() {
  const keys = await createKeyPair();
  const credentialId = 'cred-1';
  const int = (b) => { let i = 0; while (i < 31 && b[i] === 0) i++; b = b.slice(i); return [0x02, b.length + (b[0] >> 7), ...(b[0] >> 7 ? [0] : []), ...b]; };
  return {
    type: 'passkey', credentialId, publicKey: await exportPublicKey(keys.publicKey),
    async approve(challenge, { origin = ORIGIN, rpId = RP_ID, flags = 0x05, type = 'webauthn.get' } = {}) {
      const client = utf8(JSON.stringify({ type, challenge, origin }));
      const auth = new Uint8Array([...(await sha256(rpId)), flags, 0, 0, 0, 1]);
      const raw = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keys.privateKey,
        new Uint8Array([...auth, ...(await sha256(client))])));
      const body = [...int(raw.slice(0, 32)), ...int(raw.slice(32))];
      return { credentialId, clientDataJSON: toBase64Url(client), authenticatorData: toBase64Url(auth),
        signature: toBase64Url(new Uint8Array([0x30, body.length, ...body])) };
    },
  };
}

export { fromBase64Url };
