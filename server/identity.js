// Signs residents in through UAE PASS or another OAuth 2.0 / OpenID Connect provider.
// Sidq keeps only the name and a keyed hash of the phone number.

import { createHash, randomBytes } from 'node:crypto';
import { SidqError, normalisePhone } from '../core/service.js';

const STATE_MS = 10 * 60_000;
const failed = (reason) => new SidqError('sign-in-failed', reason, 401);

export class IdentityProvider {
  constructor(service, provider, redirectUri) { Object.assign(this, { service, provider, redirectUri }); }

  // Returns the address to send the browser to, and a secret for its cookie.
  begin(language = 'en') {
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    this.service.store.insert('challenges', { id: state, purpose: 'identity', subject: verifier, until: this.service.now() + STATE_MS });
    const { provider: p } = this;
    const url = new URL(p.authorizeUrl);
    url.search = new URLSearchParams({ response_type: 'code', client_id: p.clientId, redirect_uri: this.redirectUri, scope: p.scope, state,
      ...(p.style === 'uaepass' ? { acr_values: p.acr, ui_locales: language === 'ar' ? 'ar' : 'en' }
        : { code_challenge_method: 'S256', code_challenge: createHash('sha256').update(verifier).digest('base64url') }) });
    return { url: url.href, state };
  }

  async finish({ code, state, cookieState }) {
    const saved = state && state === cookieState ? this.service.store.get('challenges', state) : null;
    if (saved) this.service.store.remove('challenges', { id: state });
    if (saved?.purpose !== 'identity' || saved.until <= this.service.now() || !code) throw failed('The sign-in link expired. Please try again.');

    const { access_token: token } = await this.#json(...this.#tokenRequest(code, saved.subject));
    if (!token) throw failed('The identity provider did not confirm the sign-in.');
    const person = await this.#json(this.provider.userinfoUrl, { headers: { Authorization: `Bearer ${token}` } });

    // SOP1 is a basic UAE PASS account whose owner has not proved who they are.
    if (this.provider.style === 'uaepass' && !/^SOP[23]$/i.test(person.userType ?? '')) {
      throw new SidqError('basic-account', 'Please verify your UAE PASS account first.', 403);
    }
    const phone = String(person[this.provider.phoneClaim] ?? '');
    return this.service.openResidentSession({ phone: normalisePhone(/^971\d+$/.test(phone) ? `+${phone}` : phone), name: person[this.provider.nameClaim] ?? 'Resident' });
  }

  #tokenRequest(code, verifier) {
    const p = this.provider;
    const params = new URLSearchParams({ grant_type: 'authorization_code', redirect_uri: this.redirectUri, code });
    const headers = { Authorization: `Basic ${Buffer.from(`${p.clientId}:${p.clientSecret}`).toString('base64')}` };
    // UAE PASS expects the values in the address and this exact content type.
    if (p.style === 'uaepass') return [`${p.tokenUrl}?${params}`, { method: 'POST', headers: { ...headers, 'Content-Type': 'multipart/form-data' } }];
    params.set('code_verifier', verifier);
    return [p.tokenUrl, { method: 'POST', headers: { ...headers, 'Content-Type': 'application/x-www-form-urlencoded' }, body: params.toString() }];
  }

  async #json(url, options) {
    let res;
    try { res = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(10_000) }); } catch { throw failed('The identity provider could not be reached.'); }
    if (!res.ok) throw failed('The identity provider refused the sign-in.');
    return res.json().catch(() => { throw failed('The identity provider sent an unreadable answer.'); });
  }
}
