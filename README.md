<div align="center">

<a href="https://rehanscripts.github.io/Sidq-DeepfakeX-Challenge/"><img src="docs/banner.png" alt="Sidq: verify the caller, not the voice. Two phones on the same call: the real officer shows Verified, the AI clone shows Not verified."></a>

[![Live demo](https://img.shields.io/badge/Live_demo-open-0B7354?style=for-the-badge)](https://rehanscripts.github.io/Sidq-DeepfakeX-Challenge/)
[![Tests](https://img.shields.io/github/actions/workflow/status/RehanScripts/Sidq-DeepfakeX-Challenge/test.yml?branch=main&style=for-the-badge&label=Tests)](https://github.com/RehanScripts/Sidq-DeepfakeX-Challenge/actions/workflows/test.yml)
![Node.js 22 or later](https://img.shields.io/badge/Node.js-22+-13203A?style=for-the-badge)
![No dependencies](https://img.shields.io/badge/Dependencies-0-13203A?style=for-the-badge)
[![MIT licence](https://img.shields.io/badge/Licence-MIT-13203A?style=for-the-badge)](LICENSE)

**[Demo](#see-it-work)** · **[How it works](#how-it-works)** · **[Features](#three-ways-it-helps)** · **[Staff portal](#built-for-real-work)** · **[Run it](#run-it-yourself)** · **[Evidence](#evidence)** · **[Limits](#what-it-does-not-stop)** · **[Next steps](#next-steps)**

</div>

AI can copy an officer's voice. **Sidq** (صدق, "truthfulness") lets a resident check the call instead. One button shows whether an official call is genuine, who is calling and why. It never records or analyses audio.

> [!NOTE]
> A pilot-stage student project for the **DeepfakeX Challenge**, Digital Identity Protection track. The live demo uses made-up people and data. This is not an official Dubai Police service, and Dubai Police has not reviewed or approved it.

## See it work

The same voice calls twice. Only one call is real.

<div align="center">
<img src="docs/demo.gif" width="820" alt="Animated walkthrough. A real officer registers a call and Mariam's phone shows Verified. An AI clone then calls with the same voice and her phone shows Not verified.">
</div>

**[Try the guided demo](https://rehanscripts.github.io/Sidq-DeepfakeX-Challenge/)** or **[open the staff portal](https://rehanscripts.github.io/Sidq-DeepfakeX-Challenge/staff.html)**. There is nothing to install, and nothing you do there is sent anywhere.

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
  "v": 2,
  "kid": "which signing key was used",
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
<td valign="top"><b>Early warning</b><br>When five residents report the same fake caller within an hour, a supervisor can warn everyone.</td>
</tr>
</table>

## Built for real work

<div align="center"><img src="docs/portal.png" width="820" alt="The staff portal overview: calls registered, share checked by residents, time to check, and failed checks over time"></div>

| Person | What they do |
|---|---|
| **Officer** | Registers a call in a few seconds, in English or Arabic |
| **Supervisor** | Watches active calls, reviews public alerts, suspends an account at once |
| **Administrator** | Adds staff, connects phone systems |
| **Contact centre** | Registers calls automatically through an [API](docs/INTEGRATION.md), so officers do nothing extra |
| **Resident** | Signs in with UAE PASS, then checks a call with one tap |

Staff sign in with passkeys, so there are no passwords to steal. Every action goes into a tamper-evident log.

## Run it yourself

You need [Node.js](https://nodejs.org) 22.13 or later. There are no packages to install.

```bash
git clone https://github.com/RehanScripts/Sidq-DeepfakeX-Challenge.git
cd Sidq-DeepfakeX-Challenge
npm start        # guided demo with made-up people
npm run trial    # the production version, with a real database
```

Both open at **http://localhost:3000**. The staff portal is at **/staff**. `npm run trial` prints a setup code for the first administrator and uses a stand-in for UAE PASS.

<details>
<summary><b>A two-minute tour of the demo</b></summary>
<br>

1. **Official call.** Press **Register and call**, then **Check this call** on the phone. The result is **Verified**.
2. Switch to **AI clone of the officer** and press **Call Mariam**. Check again. The result is **Not verified**.
3. Try the other three attacks: steal, edit or forge a record. Each one fails, and the reason is shown under the form.
4. **Family call.** Set up Omar's phone, then check Omar from Mariam's phone. Answer yes, then try again and answer no.
5. **Staff portal.** Choose Supervisor and review the waiting alert.

</details>

| Guide | For |
|---|---|
| [Deployment](docs/DEPLOY.md) | IT teams: Docker, settings, backups, keys |
| [Phone system integration](docs/INTEGRATION.md) | Contact centres |
| [Threat model](docs/THREAT_MODEL.md) | Security reviewers |
| [Pilot plan](docs/PILOT.md) | Decision makers |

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
| Register a call from a resident's account | Blocked | Roles are checked on every request |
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
    RA[Resident app] --> SV
    SP[Staff portal] --> SV
    CC[Contact centre] -->|API key| SV
    UP[UAE PASS] -->|sign-in| SV
    subgraph SV [Sidq server]
        direction TB
        AC[Who may do what] --> RU[Rules in core/]
        RU --> KE[Encrypted signing keys]
        RU --> AU[Audit log]
    end
    SV --> DB[(SQLite database)]
```

The same `core/` code runs on the server and inside the live demo, so the demo is not a mock-up.

| Need | Standard used |
|---|---|
| Signed call records | ECDSA P-256 with SHA-256 (Web Crypto API) |
| Staff sign-in and family approval | Passkeys (WebAuthn) |
| Hidden phone numbers | HMAC-SHA-256 |
| Encrypted signing keys | AES-256-GCM |
| Resident sign-in | OAuth 2.0 with UAE PASS, or OpenID Connect |

<details>
<summary><b>Project structure</b></summary>
<br>

```
core/        Rules, signing and checking. Runs in Node.js and in the browser.
app/         Resident app, staff portal and guided demo.
server/      HTTP server, database, UAE PASS sign-in and operator commands.
config/      Example list of organisations, departments and call reasons.
test/        Automated tests.
scripts/     Attack tests, one-computer trial and a stand-in for UAE PASS.
docs/        Guides, results and images.
```

</details>

<details>
<summary><b>What is real, and what is simulated or missing?</b></summary>
<br>

| Working and tested | Not done yet |
|---|---|
| Signed records, passkeys, roles, audit log, database, backups | Independent security test |
| UAE PASS sign-in, built to its public documentation | Tested only against a stand-in. Real use needs UAE PASS approval |
| API for contact centres | Connection to a real phone system |
| Docker files | They could not be built and tested in the development environment |
| English and Arabic | Review of the Arabic by a native speaker |
| One server with one database | High availability, hardware key storage, push notifications |

**Do not use this with real residents until the [checklist](docs/DEPLOY.md#before-real-residents-use-it) is complete.**

</details>

## Next steps

- [x] Working prototype with automated attack tests
- [x] Staff portal, database, roles, UAE PASS sign-in flow and phone system API
- [ ] Independent security review
- [ ] Volunteer study: genuine calls and simulated scams, with and without Sidq
- [ ] Pilot with one department that already calls residents

The biggest open question is human: will a frightened person remember to check? The volunteer study is designed to answer it.

## Credits

Concept and project by **Rehan Pinjari**, K.K. Wagh Institute of Engineering Education and Research.

Code written with AI assistance (Claude). Fonts: Readex Pro and IBM Plex Sans, under the SIL Open Font License. Code licence: [MIT](LICENSE).
