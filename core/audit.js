// A log where each entry includes the hash of the one before it.
// Editing or removing an old entry breaks every hash after it.

import { hashObject } from './crypto.js';

export class AuditLog {
  entries = [];
  #queue = Promise.resolve();

  add(entry) {
    this.#queue = this.#queue.then(async () => {
      const body = { ...entry, n: this.entries.length, prev: this.entries.at(-1)?.hash ?? 'start' };
      this.entries.push({ ...body, hash: await hashObject(body) });
    });
    return this.#queue;
  }

  async isIntact() {
    let prev = 'start';
    for (const [n, { hash, ...body }] of this.entries.entries()) {
      if (body.n !== n || body.prev !== prev || hash !== (await hashObject(body))) return false;
      prev = hash;
    }
    return true;
  }
}
