// A stand-in for UAE PASS, for trying Sidq without a UAE PASS account.
// It follows the public documentation: the same three addresses, HTTP Basic, values
// in the query string and a multipart content type. It does not check who you are.

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';

export function createMock({ clientId = 'sidq-trial', clientSecret = 'sidq-trial-secret', people } = {}) {
  const list = people ?? [['Mariam Example', '971500000042', 'SOP3'], ['Omar Example', '971500000077', 'SOP2'], ['Basic Account', '971500000011', 'SOP1']]
    .map(([fullnameEN, mobile, userType]) => ({ fullnameEN, mobile, userType, uuid: mobile }));
  const codes = new Map(), tokens = new Map();
  const json = (res, status, data) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data)); };

  return createServer((req, res) => {
    const url = new URL(req.url, 'http://x'), q = url.searchParams;
    if (url.pathname === '/idshub/authorize') {
      if (q.get('client_id') !== clientId || q.get('response_type') !== 'code' || !q.get('state') || !q.get('acr_values')) return json(res, 400, { error: 'invalid_request' });
      if (q.has('person')) {
        const code = randomBytes(16).toString('hex');
        codes.set(code, { person: list[Number(q.get('person'))], redirect: q.get('redirect_uri'), until: Date.now() + 10_000 });
        res.writeHead(302, { Location: `${q.get('redirect_uri')}?${new URLSearchParams({ code, state: q.get('state') })}` });
        return res.end();
      }
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(`<!DOCTYPE html><title>Test sign-in</title><body style="font:18px/1.6 system-ui;max-width:30em;margin:4em auto;padding:0 1em"><h1>Test sign-in</h1><p>This page stands in for UAE PASS during a trial. Choose a made-up person.</p>${list.map((p, i) => { q.set('person', i); return `<p><a href="?${q.toString().replaceAll('&', '&amp;')}">${p.fullnameEN} (${p.userType})</a></p>`; }).join('')}`);
    }
    if (url.pathname === '/idshub/token' && req.method === 'POST') {
      const basic = `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
      if (!req.headers['content-type']?.startsWith('multipart/form-data')) return json(res, 500, { error: 'server_error' });
      if (req.headers.authorization !== basic) return json(res, 401, { error: 'invalid_client' });
      const found = codes.get(q.get('code'));
      codes.delete(q.get('code'));
      if (!found || found.until < Date.now() || found.redirect !== q.get('redirect_uri')) return json(res, 400, { error: 'invalid_grant' });
      const token = randomBytes(16).toString('hex');
      tokens.set(token, found.person);
      return json(res, 200, { access_token: token, token_type: 'Bearer', expires_in: 3600 });
    }
    if (url.pathname === '/idshub/userinfo') {
      const person = tokens.get(req.headers.authorization?.slice(7));
      return person ? json(res, 200, person) : json(res, 401, { error: 'invalid_token' });
    }
    return json(res, 404, { error: 'not_found' });
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  createMock().listen(4000, '127.0.0.1', () => console.log('Stand-in for UAE PASS: http://localhost:4000'));
}
