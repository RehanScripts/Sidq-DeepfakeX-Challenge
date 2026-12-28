// Small wrappers around the Web Crypto API.
// The same file runs in Node.js and in the browser, so the server and the
// resident's phone use exactly the same signing and checking code.

const subtle = globalThis.crypto.subtle;
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
const ECDSA = { name: 'ECDSA', hash: 'SHA-256' };
const encoder = new TextEncoder();

export const utf8 = (text) => encoder.encode(text);

export function toBase64Url(bytes) {
  let s = '';
  for (const b of new Uint8Array(bytes)) s += String.fromCharCode(b);
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

// Strict: rejects text that decodes to the same bytes but is written differently.
export function fromBase64Url(text) {
  if (typeof text !== 'string' || !/^[A-Za-z0-9_-]*$/.test(text)) throw new Error('Invalid base64url');
  const raw = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(raw, (c) => c.charCodeAt(0));
  if (toBase64Url(bytes) !== text) throw new Error('Non-canonical base64url');
  return bytes;
}

// One fixed text form for an object, so both sides sign and check the same bytes.
export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  if (value === undefined) throw new Error('Cannot sign undefined');
  return JSON.stringify(value);
}

export const randomId = (bytes = 16) => toBase64Url(crypto.getRandomValues(new Uint8Array(bytes)));

export const sha256 = async (data) =>
  new Uint8Array(await subtle.digest('SHA-256', typeof data === 'string' ? utf8(data) : data));

export const hashObject = async (object) => toBase64Url(await sha256(canonical(object)));

export const createKeyPair = (extractable = false) => subtle.generateKey(EC, extractable, ['sign', 'verify']);

export const exportPrivateKey = async (key) => new Uint8Array(await subtle.exportKey('pkcs8', key));
export const importPrivateKey = (pkcs8) => subtle.importKey('pkcs8', pkcs8, EC, false, ['sign']);

export const exportPublicKey = async (key) => toBase64Url(await subtle.exportKey('spki', key));

export const importPublicKey = (spki) => subtle.importKey('spki', fromBase64Url(spki), EC, true, ['verify']);

export const signObject = async (privateKey, object) =>
  toBase64Url(await subtle.sign(ECDSA, privateKey, utf8(canonical(object))));

export async function verifyObject(publicKey, object, signature) {
  try {
    return await subtle.verify(ECDSA, publicKey, fromBase64Url(signature), utf8(canonical(object)));
  } catch {
    return false;
  }
}

export const verifyBytes = (publicKey, signature, data) => subtle.verify(ECDSA, publicKey, signature, data);

export const importHmacKey = (raw) => subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);

export const hmac = async (key, text) => toBase64Url(await subtle.sign('HMAC', key, utf8(text)));

export const hashText = async (text) => toBase64Url(await sha256(String(text)));

export function sameText(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
