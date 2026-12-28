// The same methods as MemoryStore, on SQLite. SQLite is built into Node.js, so
// there is nothing extra to install. One server handles one database file.

import { DatabaseSync } from 'node:sqlite';
import { SCHEMA } from '../core/store.js';

const VERSION = 1;
const quote = (name) => `"${name}"`;

export class SqliteStore {
  #db;
  #cache = new Map();

  constructor(path) {
    this.#db = new DatabaseSync(path);
    this.#db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
    const { user_version: found } = this.#db.prepare('PRAGMA user_version').get();
    if (found > VERSION) throw new Error(`This database was made by a newer version of Sidq (${found}).`);
    if (found < VERSION) this.#create();
  }

  #create() {
    const sql = ['BEGIN'];
    for (const [table, { text, int, index }] of Object.entries(SCHEMA)) {
      const columns = [...text.map((c) => `${quote(c)} TEXT${c === 'id' ? ' PRIMARY KEY NOT NULL' : ''}`), ...int.map((c) => `${quote(c)} INTEGER`)];
      sql.push(`CREATE TABLE ${quote(table)} (${columns.join(', ')}) STRICT`);
      for (const c of index) sql.push(`CREATE INDEX ${quote(`${table}_${c}`)} ON ${quote(table)} (${quote(c)})`);
    }
    sql.push(`PRAGMA user_version = ${VERSION}`, 'COMMIT');
    this.#db.exec(`${sql.join(';\n')};`);
  }

  #run(sql) {
    if (!this.#cache.has(sql)) this.#cache.set(sql, this.#db.prepare(sql));
    return this.#cache.get(sql);
  }

  // Names come from the code, values are always bound as parameters.
  #where(table, where) {
    const known = new Set([...SCHEMA[table].text, ...SCHEMA[table].int]);
    const parts = [], values = [];
    for (const [c, v] of Object.entries(where)) {
      if (!known.has(c)) throw new Error(`Unknown column ${table}.${c}`);
      if (v === null) parts.push(`${quote(c)} IS NULL`);
      else if (typeof v !== 'object') { parts.push(`${quote(c)} = ?`); values.push(v); }
      else if ('gt' in v) { parts.push(`${quote(c)} > ?`); values.push(v.gt); }
      else if ('lt' in v) { parts.push(`${quote(c)} < ?`); values.push(v.lt); }
      else { parts.push(`${quote(c)} IN (${v.in.map(() => '?').join(', ')})`); values.push(...v.in); }
    }
    return [parts.length ? ` WHERE ${parts.join(' AND ')}` : '', values];
  }

  insert(table, row) {
    const columns = [...SCHEMA[table].text, ...SCHEMA[table].int];
    this.#run(`INSERT INTO ${quote(table)} (${columns.map(quote).join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(...columns.map((c) => row[c] ?? null));
  }

  get(table, id) {
    const row = this.#run(`SELECT * FROM ${quote(table)} WHERE "id" = ?`).get(id);
    return row && { ...row };
  }

  update(table, id, patch) {
    this.#where(table, patch);
    const columns = Object.keys(patch);
    this.#run(`UPDATE ${quote(table)} SET ${columns.map((c) => `${quote(c)} = ?`).join(', ')} WHERE "id" = ?`)
      .run(...columns.map((c) => patch[c] ?? null), id);
  }

  list(table, where = {}, { by, desc = false, limit } = {}) {
    const [clause, values] = this.#where(table, where);
    if (by) this.#where(table, { [by]: null });
    const order = by ? ` ORDER BY ${quote(by)} ${desc ? 'DESC' : 'ASC'}` : '';
    return this.#run(`SELECT * FROM ${quote(table)}${clause}${order}${limit ? ` LIMIT ${Number(limit)}` : ''}`).all(...values).map((r) => ({ ...r }));
  }

  count(table, where = {}) {
    const [clause, values] = this.#where(table, where);
    return this.#run(`SELECT COUNT(*) AS n FROM ${quote(table)}${clause}`).get(...values).n;
  }

  remove(table, where) {
    const [clause, values] = this.#where(table, where);
    if (!clause) throw new Error('Refusing to empty a whole table');
    this.#run(`DELETE FROM ${quote(table)}${clause}`).run(...values);
  }

  // A complete, consistent copy that can be taken while the server is running.
  backup(path) { this.#db.prepare('VACUUM INTO ?').run(path); }
  close() { this.#db.close(); }
}
