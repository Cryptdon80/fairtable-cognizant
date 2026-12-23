# FairTable independent verifier

One file, zero dependencies, Node 18 or later. It does not import
`core.js` or any FairTable code. It reimplements the public formats
from their stated rules with the Node standard library only, so it can
be copied anywhere and run offline.

```bash
node verifier/verify.mjs --self-test
node verifier/verify.mjs fairtable-verification-bundle.json
node verifier/verify.mjs fairtable-verification-bundle.json --jwks jwks.json --pin <64 hex fingerprint>
```

Accepted inputs: a verification bundle from `verify.html`, a receipt,
a signed audit manifest envelope, or a payment attestation. Add
`--json` for machine readable output. Exit code 0 is a pass, 1 is a
failed check, 2 is a malformed command or unreadable JSON.

Checked: bundle, receipt, sheet, audit chain, manifest and payment
hashes recomputed from scratch. Ed25519 signature over the canonical
manifest payload. Public key shape, recomputed fingerprint, kid, JWKS
key bytes matching the signing key, and the pinned fingerprint when
supplied. Payment attestation status, milestone total, deterministic
transfer_id, memo and deep link binding, and no account details or
private mandate fields anywhere.

Honest limits. Without `--pin`, a pass proves integrity under the
carried key, not signer identity. Pin the fingerprint, which is also
the JWKS kid, through a channel you already trust. An ephemeral
prototype key is labelled and its fingerprint changes on server
restart. The payment attestation is prepared, not settled. Settlement
must be read from the payment rail record carrying the transfer_id in
its memo field. Nothing here is official Open Agentic Web conformance.
