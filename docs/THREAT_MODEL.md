# Threat model

## What Sidq protects

A resident on a live call should be able to answer one question: "Is this organisation really calling me now, and why?"

## Attacks it stops

All rows except faked caller numbers are covered by an automated test or by `npm run evaluate`.

| Attack | Defence |
|---|---|
| Cloned voice or face | Audio and video are never used as proof. Without a signed record the check fails. |
| Faked caller number or name | The number is never used as proof. |
| Edited record | Any change breaks the signature. |
| Old record sent again | Records expire after 15 minutes. The phone checks the time itself. |
| Another resident's record | Each record names one resident through a keyed hash of their number. |
| Record signed by the scammer | The phone accepts only the register's public key. |
| Approval for AED 100 reused for AED 50,000 | A relative's approval signs the hash of the exact request. |
| Approval collected on a look-alike site | The passkey proof includes the website address. |
| New phone added by a thief | A replacement device waits 24 hours before it can approve. |
| One person faking an alert | An alert needs reports from five different residents. |
| Guessing a staff PIN | The account locks for five minutes after five wrong attempts. |

## Attacks it does not stop

| Gap | Why | What would reduce it |
|---|---|---|
| **A scam call while a genuine call is registered to the same resident** | The check shows the genuine record, because it cannot tell which of two calls the resident is on. | The app shows the reason and asks if it matches. Officers end records when they hang up. Shorter expiry times. |
| A dishonest officer | They can register a real record. | Hourly limits, a log tied to each login, and supervisor review. |
| A stolen signing key | The thief could sign any record. | Keep the key in a hardware security module and rotate it. This prototype keeps it in memory. |
| Malware on the resident's phone | It could change what the screen shows. | Outside what an app can solve alone. |
| Fake Sidq app or website | It could always say "Verified". | Put the button inside an official app people already have. |
| A resident who never checks | The tool cannot help. | Public awareness, and the volunteer study. This is the biggest open question. |
| A group of real accounts faking an alert | Five accounts are enough in this prototype. | Verified identities and a person reviewing each alert. |

## Privacy

- Call audio, video and content are never collected.
- A record holds a keyed hash of the phone number, not the number.
- Officers choose a reason from a list, so case details cannot leak into a record.
- Reports need consent, and hold only the claimed organisation, the channel and the time, plus the hash that prevents double counting.
- Expired records are deleted after an hour, and reports after a day. Deletion runs when the next call is registered.
