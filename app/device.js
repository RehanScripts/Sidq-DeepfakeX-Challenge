// Passkeys: approving with a fingerprint, face, device PIN or security key.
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
    rp: { name: 'Sidq', id: location.hostname },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name, displayName: name },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }], // ES256
    authenticatorSelection: { userVerification: 'required' },
    timeout: 120_000,
  } });
  return { type: 'passkey', credentialId: toBase64Url(cred.rawId), publicKey: toBase64Url(cred.response.getPublicKey()) };
}

// The proof covers this one challenge, so it cannot be reused for anything else.
export async function sign(credentialIds, challenge) {
  const demo = credentialIds.find((id) => demoKeys.has(id));
  if (demo) return { credentialId: demo, challenge, signature: await signObject(demoKeys.get(demo), { challenge }) };
  const { rawId, response } = await navigator.credentials.get({ publicKey: {
    challenge: fromBase64Url(challenge), rpId: location.hostname, userVerification: 'required', timeout: 120_000,
    allowCredentials: credentialIds.map((id) => ({ type: 'public-key', id: fromBase64Url(id) })),
  } });
  return { credentialId: toBase64Url(rawId), challenge, clientDataJSON: toBase64Url(response.clientDataJSON),
    authenticatorData: toBase64Url(response.authenticatorData), signature: toBase64Url(response.signature) };
}
