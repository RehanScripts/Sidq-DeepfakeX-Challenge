// The tables Sidq uses, and an in-memory version of them for tests and the browser demo.
// server/sqlite-store.js provides the same six methods on a real database.

export const SCHEMA = {
  staff: { text: ['id', 'name', 'org', 'department', 'role', 'status', 'inviteHash'], int: ['inviteUntil', 'createdAt', 'lastSeenAt'], index: ['org'] },
  staffPasskeys: { text: ['id', 'staffId', 'type', 'publicKey'], int: ['createdAt'], index: ['staffId'] },
  residents: { text: ['id', 'name'], int: ['createdAt'], index: [] },
  sessions: { text: ['id', 'kind', 'subject'], int: ['createdAt', 'seenAt', 'until'], index: ['subject'] },
  challenges: { text: ['id', 'purpose', 'subject'], int: ['until'], index: [] },
  calls: { text: ['id', 'record', 'signature', 'org', 'department', 'residentRef', 'staffId', 'source', 'externalId', 'masked', 'endedBy'], int: ['issuedAt', 'expiresAt', 'endedAt', 'firstCheckedAt'], index: ['residentRef', 'staffId', 'org', 'externalId'] },
  checks: { text: ['id', 'result', 'org'], int: ['at'], index: ['at'] },
  reports: { text: ['id', 'residentRef', 'org', 'channel'], int: ['at'], index: ['org'] },
  alerts: { text: ['id', 'org', 'state', 'decidedBy'], int: ['residents', 'openedAt', 'decidedAt', 'endsAt'], index: ['org'] },
  links: { text: ['id', 'personA', 'personB', 'nameA', 'nameB'], int: ['createdAt'], index: ['personA', 'personB'] },
  linkCodes: { text: ['id', 'residentRef', 'name'], int: ['until'], index: [] },
  devices: { text: ['id', 'residentRef', 'type', 'publicKey'], int: ['createdAt', 'activeFrom'], index: ['residentRef'] },
  requests: { text: ['id', 'details', 'linkId', 'fromRef', 'toRef', 'status', 'challenge', 'method'], int: ['createdAt', 'expiresAt'], index: ['toRef', 'fromRef'] },
  integrations: { text: ['id', 'name', 'org', 'department', 'secretHash', 'status'], int: ['createdAt', 'lastUsedAt'], index: ['secretHash', 'org'] },
  keys: { text: ['id', 'publicKey', 'sealed', 'state'], int: ['createdAt', 'retiredAt'], index: [] },
  secrets: { text: ['id', 'sealed'], int: [], index: [] },
  audit: { text: ['id', 'actor', 'action', 'target', 'org', 'prev', 'hash'], int: ['n', 'at'], index: ['n', 'org'] },
};

const matches = (row, where) => Object.entries(where).every(([k, v]) => {
  if (v === null || typeof v !== 'object') return (row[k] ?? null) === v;
  if ('gt' in v) return row[k] > v.gt;
  if ('lt' in v) return row[k] !== null && row[k] < v.lt;
  return v.in.includes(row[k]);
});

// `where` accepts plain values, { gt }, { lt } and { in: [...] }.
export class MemoryStore {
  #tables = Object.fromEntries(Object.keys(SCHEMA).map((t) => [t, new Map()]));

  insert(table, row) {
    const { text, int } = SCHEMA[table];
    if (this.#tables[table].has(row.id)) throw new Error(`Duplicate id in ${table}`);
    this.#tables[table].set(row.id, Object.fromEntries([...text, ...int].map((c) => [c, row[c] ?? null])));
  }

  get(table, id) { const row = this.#tables[table].get(id); return row && { ...row }; }
  update(table, id, patch) { const row = this.#tables[table].get(id); if (row) Object.assign(row, patch); }

  list(table, where = {}, { by, desc = false, limit } = {}) {
    let rows = [...this.#tables[table].values()].filter((r) => matches(r, where));
    if (by) rows.sort((a, b) => (a[by] < b[by] ? -1 : a[by] > b[by] ? 1 : 0) * (desc ? -1 : 1));
    if (limit) rows = rows.slice(0, limit);
    return rows.map((r) => ({ ...r }));
  }

  count(table, where = {}) { return this.list(table, where).length; }

  remove(table, where) {
    for (const [id, row] of this.#tables[table]) if (matches(row, where)) this.#tables[table].delete(id);
  }

  close() {}
}
