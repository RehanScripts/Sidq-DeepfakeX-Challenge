# Threat model

## What Sidq protects

A resident on a live call should be able to answer one question: "Is this organisation really calling me now, and why?"

## Attacks it stops

These are covered by the automated tests or by `npm run evaluate`, except faked caller numbers, which Sidq simply never uses.

| Attack | Defence |
|---|---|
| Cloned voice or face | Audio and video are never used as proof. Without a signed record the check fails |
| Faked caller number or name | The number is never used as proof |
| Edited, old, redirected or self-signed record | The phone checks the signature, the time, the resident and the key itself |
| Stolen or guessed staff password | There are no passwords. Staff sign in with a passkey, which does not work on a fake site |
| Reused sign-in or approval | Each proof covers one challenge and works once |
| Approval for AED 100 reused for AED 50,000 | The approval signs the exact amount |
| New phone added by a thief | A second phone waits 24 hours before it can approve |
| Officer acting outside their role or organisation | One list decides who may call each method. Everything else is refused |
| Officer's account misused | Hourly limit, log entry for each call, and instant suspension that also ends active calls |
| One person faking a public alert | Five different residents must report, and a supervisor must publish |
| Stolen database | Phone numbers, session tokens, setup codes and system keys are stored only as hashes. Signing keys are encrypted with a master key kept elsewhere |
| Changed audit log | Each entry includes the hash of the one before |

## Attacks it does not stop

| Gap | Why | What reduces it |
|---|---|---|
| **A scam call while a genuine call is registered to the same resident** | The check cannot tell which of two calls the resident is on | The app shows the reason and asks if it matches. Phone systems end records at hang-up |
| A dishonest officer | They can register a real record | Limits, the audit log and supervisors |
| Someone who controls the server and master key | They can sign any record | A hardware security module, and separate people for the server and the key |
| Removal of the newest audit entries | The chain only protects what comes before | Save the latest hash elsewhere each day |
| Malware on the resident's phone | It can change what the screen shows | Outside what an app can solve alone |
| A fake Sidq app or site | It could always say "Verified" | Put the check inside an official app people already have |
| A resident who never checks | The tool cannot help | Awareness, and the test in [PILOT.md](PILOT.md) |

## Personal data

| Stored | Form | Deleted |
|---|---|---|
| Resident's name | Plain, from UAE PASS | When the resident deletes their account |
| Resident's phone number | Keyed hash. Staff also see a masked form such as +9715•••••42 on their own calls | Calls after 90 days |
| Call records | Department, reason, channel, times, officer | After 90 days |
| Reports of failed checks | Claimed organisation, channel, time and the hashed number, only with consent | After 30 days |
| Audit log | Who did what and when, without resident details | Kept |

Call audio, video and content are never collected.
