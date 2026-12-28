// Encrypts secrets before they are stored, with AES-256-GCM and one master key.
// The master key never goes into the database. Replace this file with calls to a
// hardware security module or cloud key service where one is available.

import { fromBase64Url, toBase64Url } from './crypto.js';

export async function createVault(masterKey) {
  if (masterKey.length !== 32) throw new Error('The master key must be 32 bytes.');
  const key = await crypto.subtle.importKey('raw', masterKey, 'AES-GCM', false, ['encrypt', 'decrypt']);
  return {
    async seal(bytes) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const data = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, bytes));
      return `${toBase64Url(iv)}.${toBase64Url(data)}`;
    },
    async open(sealed) {
      const [iv, data] = sealed.split('.').map(fromBase64Url);
      return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data));
    },
  };
}
