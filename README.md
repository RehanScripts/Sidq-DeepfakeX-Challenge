<div align="center">

<a href="https://rehanscripts.github.io/Sidq-DeepfakeX-Challenge/"><img src="docs/banner.png" alt="Sidq: verify the caller, not the voice. Two phones on the same call: the real officer shows Verified, the AI clone shows Not verified."></a>

[![Live demo](https://img.shields.io/badge/Live_demo-open-0B7354?style=for-the-badge)](https://rehanscripts.github.io/Sidq-DeepfakeX-Challenge/)
[![Tests](https://img.shields.io/github/actions/workflow/status/RehanScripts/Sidq-DeepfakeX-Challenge/test.yml?branch=main&style=for-the-badge&label=Tests)](https://github.com/RehanScripts/Sidq-DeepfakeX-Challenge/actions/workflows/test.yml)
![Node.js 20 or later](https://img.shields.io/badge/Node.js-20+-13203A?style=for-the-badge)
![No dependencies](https://img.shields.io/badge/Dependencies-0-13203A?style=for-the-badge)
[![MIT licence](https://img.shields.io/badge/Licence-MIT-13203A?style=for-the-badge)](LICENSE)

**[Demo](#see-it-work)** · **[How it works](#how-it-works)** · **[Features](#three-ways-it-helps)** · **[Run it](#run-it-yourself)** · **[Evidence](#evidence)** · **[Limits](#what-it-does-not-stop)** · **[Next steps](#next-steps)**

</div>

AI can copy an officer's voice. **Sidq** (صدق, "truthfulness") lets a resident check the call instead. One button shows whether an official call is genuine, who is calling and why. It never records or analyses audio.

> [!NOTE]
> Student prototype for the **DeepfakeX Challenge**, Digital Identity Protection track. All people, numbers and reports are made up. This is not an official Dubai Police service.

## See it work

The same voice calls twice. Only one call is real.

<div align="center">
<img src="docs/demo.gif" width="820" alt="Animated walkthrough. A real officer registers a call and Mariam's phone shows Verified. An AI clone then calls with the same voice and her phone shows Not verified.">
</div>

**[Try it in your browser](https://rehanscripts.github.io/Sidq-DeepfakeX-Challenge/)**. There is nothing to install, and nothing you do there is sent anywhere.

## The problem

- UAE authorities have [played residents a real sample of a cloned voice](https://gulfnews.com/uae/dubai-warns-of-official-looking-scam-calls-targeting-residents-1.500345127) imitating an official.
- MoHRE has [warned of deepfake videos and voice recordings](https://www.khaleejtimes.com/uae/mohre-warns-residents-deepfake-scams-impersonating-officials) that appear to come from the ministry.
- Dubai Police [advises the public](https://www.emirates247.com/uae/dubai-police-alert-public-to-ai-powered-scams-using-fake-voices-and-images/6451): **"Stop. Verify. Then act."**

The advice is right, but there is no quick way to verify someone while they are still on the line. Sidq makes that step one tap.

## How it works

```mermaid
sequenceDiagram
    actor O as Officer
    participant R as Sidq register
    actor P as Resident
    O->>R: Register call (resident, reason)
    R->>R: Sign a record, valid for 15 minutes
    O->>P: Call by phone, WhatsApp or video
    P->>R: Tap "Check this call"
    R-->>P: Signed record, or nothing
    Note over P: The phone checks the signature,<br/>the resident and the expiry time
    alt Record is genuine
        Note over P: Verified, with<br/>department and reason
    else No record, or it was changed
        Note over P: Not verified.<br/>Hang up and call 901
    end
```

A scammer can copy a voice, a face or a caller name, but cannot sign a record. The phone does not trust the network or even the register's answer: it checks the signature itself.

<details>
<summary><b>Why is there no deepfake detector?</b></summary>
<br>

A detector asks, "Does this sound fake?" It has to be updated as voice cloning improves, and it gives a probability.

Sidq asks, "Is there proof that this call is genuine?" That answer does not change when clones get better.

</details>

<details>
<summary><b>What is inside a call record?</b></summary>
<br>

```json
{
  "v": 1,
  "id": "random identifier",
  "org": "dubai-police",
  "department": "traffic",
  "reason": "accident-report",
  "channel": "phone",
  "residentRef": "keyed hash of the phone number",
  "issuedAt": 1798531200000,
  "expiresAt": 1798532100000
}
```

The register signs this with ECDSA P-256. The phone number itself is never in the record. Officers choose a reason from a list, so private case details cannot be typed in.

</details>

## Three ways it helps

<table>
<tr>
<td width="33%" align="center"><img src="docs/no-ar.png" width="230" alt="The Not verified screen in Arabic"></td>
<td width="33%" align="center"><img src="docs/omar.png" width="230" alt="Omar's phone asks whether he requested AED 10,000 from his mother"></td>
<td width="33%" align="center"><img src="docs/dash.png" width="290" alt="Dashboard with a chart of failed checks and an active alert"></td>
</tr>
<tr>
<td valign="top"><b>Official calls</b><br>Residents see who is calling and why, in English or Arabic.</td>
<td valign="top"><b>Family calls</b><br>A relative confirms the exact amount on their own phone, with a fingerprint, face or PIN.</td>
<td valign="top"><b>Early warning</b><br>When five residents report the same fake caller within an hour, every app shows a warning.</td>
</tr>
</table>

## Run it yourself

You need [Node.js](https://nodejs.org) 20 or later. There are no packages to install.

```bash
git clone https://github.com/RehanScripts/Sidq-DeepfakeX-Challenge.git
cd Sidq-DeepfakeX-Challenge
npm start
```

Then open **http://localhost:3000**.

<details>
<summary><b>A two-minute tour</b></summary>
<br>

1. **Official call.** Press **Register and call**, then **Check this call** on the phone. The result is **Verified**.
2. Switch to **AI clone of the officer** and press **Call Mariam**. Check again. The result is **Not verified**.
3. Try the other three attacks: steal, edit or forge a record. Each one fails, and the reason is shown under the form.
4. **Family call.** Set up Omar's phone, then check Omar from Mariam's phone. Answer yes, then try again and answer no.
5. **Early warning.** Add the made-up reports and watch the warning appear on the phone.

</details>

<details>
<summary><b>Use separate windows for each person</b></summary>
<br>

With the server running, open:

| Screen | Address |
|---|---|
| Staff console | http://localhost:3000/?view=staff |
| Mariam's phone | http://localhost:3000/?view=mariam |
| Omar's phone | http://localhost:3000/?view=omar |
| Early-warning dashboard | http://localhost:3000/?view=dashboard |

The demo staff account is `DP-1042` with PIN `481516`. It is public on purpose. Never reuse it.

</details>

<details>
<summary><b>Call the API directly</b></summary>
<br>

Every call is `POST /api/<method>` with a JSON body. Sign in first, then send the token in the `Authorization` header. On Windows, use Git Bash for these commands.

```bash
curl -X POST http://localhost:3000/api/staffSignIn \
  -d '{"staffId":"DP-1042","pin":"481516"}'

curl -X POST http://localhost:3000/api/registerCall \
  -H "Authorization: Bearer TOKEN_FROM_ABOVE" \
  -d '{"phone":"+971500000042","reason":"accident-report","channel":"phone"}'
```

| Area | Methods |
|---|---|
| Sign-in | `staffSignIn`, `residentSignIn` (demo only) |
| Official calls | `registerCall`, `endCall`, `myCalls`, `checkCall` |
| Family calls | `relatives`, `enrolDevice`, `askRelative`, `pendingRequests`, `answerRequest`, `requestStatus` |
| Early warning | `reportFailedCheck`, `warnings`, `dashboard` |

</details>

## Evidence

```bash
npm test           # automated tests
npm run evaluate   # runs the attacks and writes docs/RESULTS.md
```

| Attack | Result | Why it fails |
|---|:---:|---|
| Clone the voice, with no record | Blocked | No record exists |
| Use another resident's record | Blocked | It names the wrong resident |
| Replay an old record | Blocked | It has expired |
| Edit the expiry time | Blocked | The signature no longer matches |
| Copy a record and sign it with another key | Blocked | The phone accepts only the register's key |
| Reuse an AED 100 approval for AED 50,000 | Blocked | Approval is tied to the exact amount |
| Collect an approval on a look-alike website | Blocked | The passkey proof includes the site address |
| Change one random character, 20,000 times | Blocked | None were accepted |

These are tests of the protocol. They are not a deepfake detection score, and they are not a study with people. See the [full results](docs/RESULTS.md).

## What it does not stop

> [!WARNING]
> **A scam call during a genuine one.** If a scammer calls while a real call to the same resident is registered, the check shows the real record. The app shows the reason and asks if it matches, and officers end each record when they hang up. This reduces the risk but does not remove it.

It also cannot stop a dishonest officer, a stolen signing key, malware on the phone, or a resident who never checks. The [threat model](docs/THREAT_MODEL.md) covers each one and what would reduce it.

## Under the hood

```mermaid
flowchart LR
    S[Staff console] --> C
    A[Resident app] --> C
    D[Dashboard] --> C
    subgraph C [core/ shared rules]
        direction TB
        SV[service.js<br/>all rules] --> RE[records.js<br/>sign and check]
        SV --> PK[passkey.js<br/>fingerprint approval]
        SV --> AU[audit.js<br/>tamper-evident log]
    end
    C --> N[Node.js server]
    C --> B[Browser only<br/>GitHub Pages demo]
```

The same `core/` code runs on the server and inside the live demo, so the demo is not a mock-up.

| Need | Standard used |
|---|---|
| Signed call records | ECDSA P-256 with SHA-256 (Web Crypto API) |
| Fingerprint, face or PIN approval | Passkeys (WebAuthn) |
| Hidden phone numbers | HMAC-SHA-256 |
| Staff PIN storage | PBKDF2 |

<details>
<summary><b>Project structure</b></summary>
<br>

```
core/        Rules, signing and checking. Runs in Node.js and in the browser.
app/         Resident app, staff console and dashboard.
server/      Small HTTP server around core/.
test/        Automated tests.
scripts/     Attack tests that write docs/RESULTS.md.
docs/        Results, threat model and images.
index.html   The demo page.
```

</details>

<details>
<summary><b>What is real, and what is simulated or missing?</b></summary>
<br>

| Working now | Simulated or missing |
|---|---|
| Signing, checking, expiry and ending of records | The phone call itself |
| Passkey approval tied to the exact amount | Resident sign-in. A real service would need an identity provider such as UAE PASS |
| Reports, alert threshold and dashboard | The reports added by the "made-up reports" button |
| Tamper-evident log, staff limits and PIN lock | Permanent storage. Everything is lost when the server stops |
| English and Arabic resident app | Native-speaker review of the Arabic |

**Do not use this for real calls.** It has had no independent security review, and the demo sign-in is open to anyone.

</details>

## Next steps

- [x] Working prototype with automated attack tests
- [ ] Permanent storage, a protected signing key and real identity sign-in
- [ ] Independent security review
- [ ] Volunteer study: genuine calls and simulated scams, with and without Sidq
- [ ] Pilot with one department that already calls residents

The biggest open question is human: will a frightened person remember to check? The volunteer study is designed to answer it.

## Credits

Concept and project by **Rehan Pinjari**, K.K. Wagh Institute of Engineering Education and Research.

Code written with AI assistance (Claude). Fonts: Readex Pro and IBM Plex Sans, under the SIL Open Font License. Code licence: [MIT](LICENSE).
