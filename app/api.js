// One way to call Sidq, whether it runs on a server or inside this page.
import { HAS_SERVER } from './mode.js';
import { createDemoService } from '../core/demo.js';
import { SidqService } from '../core/service.js';

let local;
if (!HAS_SERVER) local = await createDemoService({ origin: location.origin, rpId: location.hostname });

export async function call(method, body = {}, token) {
  if (local) {
    if (!SidqService.PUBLIC.includes(method)) throw new Error('Unknown method');
    // Copy through JSON so that the page never shares live objects with the service.
    return JSON.parse(JSON.stringify(await local[method]({ ...body, token })));
  }
  const res = await fetch(`api/${method}`, {
    method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
  });
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.message), { code: data.error });
  return data;
}

export { HAS_SERVER };
