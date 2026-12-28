# Connecting a phone system

Officers should not need an extra step. A contact centre or phone system can register each call when an agent dials, and end the record when the agent hangs up.

## Get a key

An administrator opens **Phone systems** in the staff portal, adds the system and copies its key. The key belongs to one department and is shown once. Keep it on the server side of your phone system, never in a browser.

## When an agent dials

```bash
curl -X POST https://sidq.example.ae/v1/calls \
  -H "Authorization: Bearer sidq_..." \
  -H "Content-Type: application/json" \
  -d '{"phone":"+971500000042","reason":"accident-report","channel":"phone","agent":"agent-7","externalId":"call-81234"}'
```

```json
{ "callId": "J1HZM5sWZJn2gl7IxerZ8w", "expiresAt": 1798490226131 }
```

| Field | Needed | Meaning |
|---|:---:|---|
| `phone` | Yes | Resident's number with country code. `05...` also works |
| `reason` | Yes | A reason id from the organisation file |
| `channel` | No | `phone` (default), `whatsapp` or `video` |
| `agent` | No | Shown to supervisors and written to the audit log |
| `externalId` | No | Your own call id. Sending it again returns the same record, so retries are safe |

Register **before** the phone rings. If registration fails, let the call go ahead: the resident sees "Not verified" with the official number, which is safe.

## When the agent hangs up

```bash
curl -X POST https://sidq.example.ae/v1/calls/J1HZM5sWZJn2gl7IxerZ8w/end -H "Authorization: Bearer sidq_..."
```

This matters. It closes the time in which a scammer could benefit from a genuine record.

## Errors

Errors look like `{ "error": "bad-phone", "message": "..." }`.

| Status | Meaning |
|---|---|
| 400 | A field is wrong. Do not retry without a change |
| 401 | The key is wrong or was revoked |
| 404 | No such call for this system |
| 429 | Too many calls for this agent in an hour, or too many requests |
| 5xx | Try again with the same `externalId` |

## Showing the check inside another app

An existing government app can include the "Check this call" button instead of asking residents to install something new. It needs to:

1. Sign the resident in through UAE PASS and hold their Sidq session.
2. Call `POST /api/checkCall`.
3. Check each record on the phone with the public keys from `GET /v1/keys`. `core/records.js` shows every rule. Do not skip this step or do it on a server.
