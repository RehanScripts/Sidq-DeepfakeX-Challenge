# Results

Written by `npm run evaluate`. Run it yourself to reproduce this table.

| Attack | Stopped | Why |
|---|---|---|
| Clone the officer’s voice or face, with no record | Yes | No record exists |
| Call while a real call to someone else is active | Yes | Record belongs to another resident |
| Redirect another resident’s record | Yes | wrong-resident |
| Replay a record after it expired | Yes | expired |
| Extend the expiry time | Yes | bad-signature |
| Sign a perfect copy with the scammer’s own key | Yes | bad-signature |
| Reuse a relative’s AED 100 approval for AED 50,000 | Yes | bad-proof |
| Collect the approval on a look-alike website | Yes | bad-proof |
| Change one random character (20,000 attempts) | Yes | 0 accepted |

- Genuine registered call accepted: yes
- Lookup and signature check: median 0.12 ms, 99th percentile 0.23 ms (Node 22.24.0, 2 CPU cores, no network delay)

## What these results do not show

- They test the protocol, not people. Whether a frightened person remembers to check is still unknown.
- They are not a deepfake detection score. Sidq never analyses audio or video.
- They do not cover a dishonest officer, a stolen signing key, or malware on the resident’s phone. See [THREAT_MODEL.md](THREAT_MODEL.md).
