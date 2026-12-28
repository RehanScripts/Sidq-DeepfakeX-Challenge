// One way to call Sidq, whether it runs on a server or inside this page.
import { HAS_SERVER } from './mode.js';
import { createDemoService } from '../core/demo.js';
import { importPublicKey } from '../core/crypto.js';

let local;
export async function startLocal(options = {}) {
  if (!HAS_SERVER) local = await createDemoService({ origin: location.origin, rpId: location.hostname, ...options });
}

// Each person in the demo gets their own client. The real apps use { cookie: true },
// so the server keeps the session in a cookie that page scripts cannot read.
export class Client {
  #token; #cookie;
  constructor({ cookie = false } = {}) { this.#cookie = cookie; }

  async call(method, params = {}) {
    const result = HAS_SERVER ? await this.#remote(method, params)
      : JSON.parse(JSON.stringify(await local.handle(method, params, this.#token))); // copy, never share live objects
    if (result?.token) this.#token = result.token;
    return result;
  }

  async #remote(method, params) {
    let res;
    try {
      res = await fetch(`/api/${method}`, { method: 'POST', body: JSON.stringify(params), headers: { 'Content-Type': 'application/json',
        ...(this.#cookie && { 'X-Sidq-Web': '1' }), ...(!this.#cookie && this.#token && { Authorization: `Bearer ${this.#token}` }) } });
    } catch { throw Object.assign(new Error('No connection.'), { code: 'offline' }); }
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.message ?? 'Something went wrong.'), { code: data.error ?? 'server' });
    return data;
  }
}

const anyone = new Client();
export const info = () => anyone.call('info');
export const importKeys = async (keys) => Object.fromEntries(await Promise.all(keys.map(async ({ kid, publicKey }) => [kid, await importPublicKey(publicKey)])));
export { HAS_SERVER };
