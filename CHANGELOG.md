# Changelog

## 2026-12-23 third Arena review fixes
- Client side signed manifest verification with WebCrypto Ed25519 on Audit, pinned fingerprint check, tamper a copy demo, server route kept as cross check, unsupported browsers fail closed.
- Corpus transparency expansion on Invariants: attack class, generator, oracle and not covered per invariant, coverage by attack class, reproduce steps, exportable self hashed report.
- Race proofs: 186 interleavings enumerated across consume, idempotency, attempt budget, approval and revoke ordering, zero violations, naive check then set counterexample kept visible.
- Token lifecycle state machine and revoke UI: state badge, countdown, event log without the token, paste to load with unverified claims, revoke then verify fails, clear from page labelled as not revoking.
- Tests 62 to 70. Not deployed in this pass.

## 2026-12-23 second Arena review fixes
- Capability URL model with fragment only bearer grants, scoped claims, attenuation that only narrows, expiry, revocation and single use. Demo issuer fenced to the sample deal and never grants approve:sheet.
- Adversarial corpus invariants page. Twelve invariants, 432 seeded cases by default, same corpus hash in browser and Node tests.
- Signed audit manifest with Ed25519 sign, export and verify. Ephemeral prototype key labelled when no configured key is set.
- Trace deep links per step on Judge and Arbiter, highlighted on arrival, hostile links refused.
- Concurrency and idempotency. Parallel negotiate retries replay one attempt, single use consumption succeeds once, attempt reservations cap under parallel calls, approval replay is a no op.
- Tests 50 to 62. Not deployed in this pass.

## 2026-12-23 review upgrade
- Server sealed mandate arbiter API, sealed tokens only in browser.
- Live negotiation room, explainable engine, counterfactual simulator.
- Evidence provenance and duplicate checks.
- Audit event verification, tamper test, receipt export, sheet history.
- Creator peer exchange page with consent and origin checks.
- Tests 37 to 42.

## 2026-12-23 9.8 review fixes
- Agent trace with timestamps, status and simulated or real labels on Arbiter and judge step 1.
- Full salted SHA-256 commitment proof tool on Audit, sample proof, server returns salt only to sealing side, salt never stored or exported.
- Judge flow appendix page, three steps one click each, linked from Home and every menu.
- Adversarial evidence refusals with reasons and probing guard demo on Checks.
- Audit verify strengthened per event, tamper demo on a copy, pasted receipt verification.
- Tests 42 to 50. Not deployed in this pass.
