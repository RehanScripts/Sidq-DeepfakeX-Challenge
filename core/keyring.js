// Signing keys and the secret that hides phone numbers. Both are stored encrypted.

import { createKeyPair, exportPrivateKey, exportPublicKey, hashText, importHmacKey, importPrivateKey } from './crypto.js';

export class Keyring {
  #store; #vault; #now; #private = new Map();
  refKey;

  static async open(store, vault, now) {
    const k = new Keyring();
    k.#store = store; k.#vault = vault; k.#now = now;
    if (!store.get('secrets', 'phone-hash')) {
      store.insert('secrets', { id: 'phone-hash', sealed: await vault.seal(crypto.getRandomValues(new Uint8Array(32))) });
    }
    k.refKey = await importHmacKey(await vault.open(store.get('secrets', 'phone-hash').sealed));
    if (!store.count('keys', { state: 'active' })) await k.rotate();
    return k;
  }

  async rotate() {
    const pair = await createKeyPair(true);
    const publicKey = await exportPublicKey(pair.publicKey);
    const id = (await hashText(publicKey)).slice(0, 12);
    const sealed = await this.#vault.seal(await exportPrivateKey(pair.privateKey));
    for (const old of this.#store.list('keys', { state: 'active' })) this.#store.update('keys', old.id, { state: 'retired', retiredAt: this.#now() });
    this.#store.insert('keys', { id, publicKey, sealed, state: 'active', createdAt: this.#now() });
    return id;
  }

  async active() {
    const { id, sealed } = this.#store.list('keys', { state: 'active' })[0];
    if (!this.#private.has(id)) this.#private.set(id, await importPrivateKey(await this.#vault.open(sealed)));
    return { kid: id, privateKey: this.#private.get(id) };
  }

  // A replaced key stays valid just long enough for the last records it signed.
  publicKeys(graceMs) {
    return this.#store.list('keys').filter((k) => k.state === 'active' || k.retiredAt > this.#now() - graceMs)
      .map(({ id, publicKey }) => ({ kid: id, publicKey }));
  }
}
