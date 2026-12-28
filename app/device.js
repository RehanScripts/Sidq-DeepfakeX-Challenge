// Approving on a relative's phone, with a real passkey or a simulated one.
import { createKeyPair, exportPublicKey, fromBase64Url, randomId, signObject, toBase64Url } from '../core/crypto.js';

const demoKeys = new Map(); // credentialId -> private key, kept in memory only

export const hasBuiltInPasskey = async () =>
  (await globalThis.PublicKeyCredential?.isUserVerifyingPlatformAuthenticatorAvailable?.().catch(() => false)) ?? false;

export async function createDemoKey() {
  const keys = await createKeyPair();
  const credentialId = randomId();
  demoKeys.set(credentialId, keys.privateKey);
  return { type: 'demo-key', credentialId, publicKey: await exportPublicKey(keys.publicKey) };
}

export async function createPasskey(name) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: crypto.getRandomValues(new Uint8Array(32)),
    rp: { name: 'Sidq demo', id: location.hostname },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: `${name} (Sidq demo)`, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }], // ES256
    authenticatorSelection: { userVerification: 'required' },
    timeout: 60_000,
  } });
  return { type: 'passkey', credentialId: toBase64Url(cred.rawId), publicKey: toBase64Url(cred.response.getPublicKey()) };
}

// The challenge is the hash of the exact request, so the approval covers that request only.
export async function approve({ type, credentialId }, challenge) {
  if (type === 'demo-key') {
    return { credentialId, signature: await signObject(demoKeys.get(credentialId), { challenge }) };
  }
  const { response } = await navigator.credentials.get({ publicKey: {
    challenge: fromBase64Url(challenge), rpId: location.hostname, userVerification: 'required', timeout: 60_000,
    allowCredentials: [{ type: 'public-key', id: fromBase64Url(credentialId) }],
  } });
  return { credentialId, clientDataJSON: toBase64Url(response.clientDataJSON),
    authenticatorData: toBase64Url(response.authenticatorData), signature: toBase64Url(response.signature) };
}
