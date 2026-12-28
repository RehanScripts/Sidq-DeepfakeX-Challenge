// Checks a passkey (WebAuthn) approval: a fingerprint, face or device PIN.
// The passkey signs a challenge that is the hash of the exact request, so an
// approval for one amount can never be reused for another.
//
// Kept small so that it can be read in one sitting and run in the browser demo.
// A production system should use a maintained library such as SimpleWebAuthn.

import { fromBase64Url, importPublicKey, sameText, sha256, toBase64Url, verifyBytes } from './crypto.js';

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;

// Passkeys return the signature in DER form. Web Crypto expects 64 raw bytes.
export function derToRaw(der) {
  const readInt = (at) => {
    if (der[at] !== 0x02) throw new Error('Bad DER integer');
    const end = at + 2 + der[at + 1];
    let bytes = der.slice(at + 2, end);
    while (bytes.length > 32 && bytes[0] === 0) bytes = bytes.slice(1);
    if (bytes.length > 32 || end > der.length) throw new Error('Bad DER length');
    const out = new Uint8Array(32);
    out.set(bytes, 32 - bytes.length);
    return [out, end];
  };
  if (der[0] !== 0x30 || der[1] !== der.length - 2) throw new Error('Bad DER sequence');
  const [r, next] = readInt(2);
  const [s, end] = readInt(next);
  if (end !== der.length) throw new Error('Extra DER bytes');
  const raw = new Uint8Array(64);
  raw.set(r);
  raw.set(s, 32);
  return raw;
}

export async function verifyPasskey(proof, { publicKey, challenge, origin, rpId }) {
  try {
    const clientBytes = fromBase64Url(proof.clientDataJSON);
    const client = JSON.parse(new TextDecoder().decode(clientBytes));
    if (client.type !== 'webauthn.get' || client.challenge !== challenge || client.origin !== origin) return false;

    const auth = fromBase64Url(proof.authenticatorData);
    if (auth.length < 37) return false;
    if (!sameText(toBase64Url(auth.slice(0, 32)), toBase64Url(await sha256(rpId)))) return false;
    const needed = USER_PRESENT | USER_VERIFIED;
    if ((auth[32] & needed) !== needed) return false;

    const clientHash = await sha256(clientBytes);
    const signed = new Uint8Array(auth.length + clientHash.length);
    signed.set(auth);
    signed.set(clientHash, auth.length);
    return await verifyBytes(await importPublicKey(publicKey), derToRaw(fromBase64Url(proof.signature)), signed);
  } catch {
    return false;
  }
}
