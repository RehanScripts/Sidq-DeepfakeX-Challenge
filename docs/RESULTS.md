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
| Register a call from a resident’s account | Yes | signed-out |
| Register a call with a guessed phone-system key | Yes | signed-out |
| Change one random character (20,000 attempts) | Yes | 0 accepted |

- Genuine registered call accepted: yes
- Registering a call: median 0.8 ms, 99th percentile 2.4 ms
- Checking a call, with over 5,000 calls in the database: median 0.3 ms, 99th percentile 0.7 ms
- Audit log after 5,003 entries: intact

Timings were taken on Node 22.24.0 with 2 CPU cores and a database on disk. They leave out network delay. This is not a load test with many users at once.

## What these results do not show

- They test the protocol, not people. Whether a frightened person remembers to check is still unknown.
- They are not a deepfake detection score. Sidq never analyses audio or video.
- They do not cover a dishonest officer, a stolen signing key, or malware on the resident’s phone. See [THREAT_MODEL.md](THREAT_MODEL.md).
- They do not replace an independent security test.
