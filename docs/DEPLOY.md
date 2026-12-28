# Running Sidq on a server

This guide is for the IT team that will run a pilot. Read [what must happen before real residents use it](#before-real-residents-use-it) first.

## Try it on one computer

```bash
npm run trial
```

This runs the production version with a real database and a stand-in for UAE PASS. It prints a setup code for the first administrator. Nothing leaves the computer. Delete the `trial` folder to start again.

## Install with Docker

You need a server with Docker, a domain name that points to it, and UAE PASS client details. UAE PASS gives these to approved service providers.

1. **Organisation details.** Copy `config/catalog.example.json` to `config/catalog.json`. Add your organisations, departments, call reasons and hotline in English and Arabic.
2. **Secrets.** Create them on the server. The container runs as user 1000, so that user must be able to read them.
   ```bash
   mkdir secrets
   openssl rand -base64 32 > secrets/master-key
   nano secrets/identity-client-secret     # paste the UAE PASS client secret
   sudo chown -R 1000 secrets && sudo chmod 700 secrets && sudo chmod 600 secrets/*
   ```
3. **Settings.** Create `.env`:
   ```
   SIDQ_DOMAIN=sidq.example.ae
   IDENTITY_PROVIDER=uaepass-staging
   IDENTITY_CLIENT_ID=your-client-id
   ```
   Register `https://sidq.example.ae/auth/callback` with UAE PASS as the return address. Change the provider to `uaepass` when UAE PASS approves production.
4. **Start.**
   ```bash
   docker compose up -d --build
   docker compose exec sidq node server/cli.js create-admin --id ADMIN-1 --name "Full Name" --org example-authority --department traffic
   ```
5. The administrator opens `https://sidq.example.ae/staff`, enters the setup code and creates a passkey. They can then add staff and connect phone systems.

**Keep a copy of the master key somewhere safe and separate.** Without it, the database and its backups cannot be used.

## Settings

| Setting | Meaning |
|---|---|
| `SIDQ_MODE` | `demo` (default) or `production` |
| `SIDQ_ORIGIN` | Public address. Must start with `https://` |
| `SIDQ_DATABASE` | Path of the database file |
| `SIDQ_CATALOG` | Path of the organisation file |
| `SIDQ_MASTER_KEY` or `SIDQ_MASTER_KEY_FILE` | 32 random bytes in base64 |
| `SIDQ_TRUST_PROXY` | `1` only when a proxy you control sets `X-Forwarded-For` |
| `SIDQ_SIGN_INS_PER_MINUTE`, `SIDQ_REQUESTS_PER_MINUTE` | Limits per address. Raise them if many staff share one office address |
| `IDENTITY_PROVIDER` | `uaepass`, `uaepass-staging`, or `oidc` for another provider |
| `IDENTITY_CLIENT_ID`, `IDENTITY_CLIENT_SECRET` or `..._FILE` | From the identity provider |

Sidq refuses to start when a required setting is missing or unsafe.

## Everyday tasks

Run each command with `docker compose exec sidq node server/cli.js ...`

| Task | Command |
|---|---|
| Back up while running | `backup --to /data/backup-2027-01-31.db`, then copy the file to another machine |
| Replace the signing key | `rotate-key`. Calls already registered stay valid |
| Check the audit log | `check-audit`. Save the latest hash elsewhere each day |
| Administrator lost their device | `reset-admin --id ADMIN-1` |

Monitor `/healthz` (the server is up) and `/readyz` (the database answers). Logs are JSON lines on standard output. They hold no names, phone numbers or keys.

## Limits of this version

- One server with one database file. For high availability, write a store for your database with the same methods as `server/sqlite-store.js`.
- The signing key is encrypted on disk and used in memory. `core/vault.js` and `core/keyring.js` are the places to connect a hardware security module.
- The app does not send push notifications. A relative must open Sidq to answer a request.
- Staff sign in with Sidq passkeys. Single sign-on with a staff directory is not built.

## Before real residents use it

- [ ] Independent security test, with findings fixed
- [ ] Data protection assessment and an agreed time for keeping data. Defaults: calls 90 days, reports 30 days
- [ ] UAE PASS service provider approval, and its official sign-in button and wording
- [ ] Approval from the organisation, and from the regulator where needed
- [ ] Load test at the expected number of residents
- [ ] Review of the Arabic text by a native speaker, and an accessibility check
- [ ] A person on duty who can review alerts and suspend accounts at any hour
- [ ] A tested restore from backup
