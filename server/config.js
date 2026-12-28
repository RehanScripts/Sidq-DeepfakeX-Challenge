// Reads settings from the environment and refuses to start with unsafe ones.

import { readFileSync } from 'node:fs';
import { checkCatalog } from '../core/catalog.js';

const UAE_PASS = {
  style: 'uaepass', scope: 'urn:uae:digitalid:profile:general',
  acr: 'urn:safelayer:tws:policies:authentication:level:low',
  phoneClaim: 'mobile', nameClaim: 'fullnameEN',
};
const uaePass = (base) => ({ ...UAE_PASS, authorizeUrl: `${base}/idshub/authorize`, tokenUrl: `${base}/idshub/token`, userinfoUrl: `${base}/idshub/userinfo` });

function identityProvider(env, need) {
  const kind = env.IDENTITY_PROVIDER ?? 'uaepass';
  const provider = kind === 'uaepass' ? uaePass('https://id.uaepass.ae')
    : kind === 'uaepass-staging' ? uaePass('https://stg-id.uaepass.ae')
      : kind === 'uaepass-mock' ? uaePass(need('IDENTITY_BASE_URL'))
        : kind === 'oidc' ? { style: 'oidc', scope: 'openid profile phone', phoneClaim: env.IDENTITY_PHONE_CLAIM ?? 'phone_number', nameClaim: env.IDENTITY_NAME_CLAIM ?? 'name',
          authorizeUrl: need('IDENTITY_AUTHORIZE_URL'), tokenUrl: need('IDENTITY_TOKEN_URL'), userinfoUrl: need('IDENTITY_USERINFO_URL') }
          : null;
  if (!provider) throw new Error(`Unknown IDENTITY_PROVIDER "${kind}".`);
  return { ...provider, clientId: need('IDENTITY_CLIENT_ID'), clientSecret: secret(env, 'IDENTITY_CLIENT_SECRET', need) };
}

// Secrets can come from a file, which is how Docker and Kubernetes pass them in.
function secret(env, name, need) {
  return env[`${name}_FILE`] ? readFileSync(env[`${name}_FILE`], 'utf8').trim() : need(name);
}

export function loadConfig(env = process.env) {
  const mode = env.SIDQ_MODE ?? 'demo';
  const port = Number(env.PORT) || 3000;
  const common = { mode, port, host: env.HOST ?? '127.0.0.1', trustProxy: env.SIDQ_TRUST_PROXY === '1',
    signInsPerMinute: Number(env.SIDQ_SIGN_INS_PER_MINUTE) || 60, requestsPerMinute: Number(env.SIDQ_REQUESTS_PER_MINUTE) || 1200 };
  if (mode === 'demo') return { ...common, origin: env.SIDQ_ORIGIN ?? `http://localhost:${port}` };
  if (mode !== 'production') throw new Error('SIDQ_MODE must be "demo" or "production".');

  const need = (name) => env[name] || (() => { throw new Error(`Missing setting: ${name}`); })();
  const { origin, protocol, hostname } = new URL(need('SIDQ_ORIGIN'));
  if (protocol !== 'https:' && hostname !== 'localhost') throw new Error('SIDQ_ORIGIN must start with https:// in production.');
  const masterKey = new Uint8Array(Buffer.from(secret(env, 'SIDQ_MASTER_KEY', need), 'base64'));
  if (masterKey.length !== 32) throw new Error('SIDQ_MASTER_KEY must be 32 bytes in base64. Create one with: npm run sidq -- new-master-key');
  return { ...common, origin, masterKey, database: need('SIDQ_DATABASE'),
    catalog: checkCatalog(JSON.parse(readFileSync(need('SIDQ_CATALOG'), 'utf8'))),
    get identity() { return identityProvider(env, need); } };
}
