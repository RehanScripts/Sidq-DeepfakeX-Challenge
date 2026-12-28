// A log where each entry includes the hash of the one before it.
// Editing or removing an old entry breaks every hash after it.
// To detect removal of the newest entries, copy the latest hash somewhere else each day.

import { hashObject } from './crypto.js';

const body = ({ n, at, actor, action, target, org, prev }) => ({ n, at, actor, action, target, org, prev });

export class AuditLog {
  #store; #now;
  #queue = Promise.resolve();

  constructor(store, now) { this.#store = store; this.#now = now; }

  latest() { return this.#store.list('audit', {}, { by: 'n', desc: true, limit: 1 })[0]; }

  add(actor, action, { target = null, org = null } = {}) {
    const at = this.#now();
    const write = async (triesLeft = 5) => {
      const last = this.latest();
      const entry = body({ n: (last?.n ?? 0) + 1, at, actor, action, target, org, prev: last?.hash ?? 'start' });
      const hash = await hashObject(entry);
      try { this.#store.insert('audit', { ...entry, id: String(entry.n), hash }); } catch (e) {
        if (!triesLeft) throw e; // the command line may have added an entry at the same moment
        return write(triesLeft - 1);
      }
    };
    const result = this.#queue.then(() => write());
    this.#queue = result.catch(() => {});
    return result;
  }

  async check() {
    let prev = 'start', n = 0;
    for (const row of this.#store.list('audit', {}, { by: 'n' })) {
      if (row.n !== n + 1 || row.prev !== prev || row.hash !== (await hashObject(body(row)))) return { intact: false, brokenAt: n + 1 };
      n = row.n;
      prev = row.hash;
    }
    return { intact: true, entries: n, latest: prev };
  }
}
