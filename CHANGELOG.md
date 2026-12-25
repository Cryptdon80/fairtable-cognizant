# Changelog

## 2026-12-25 dark mode contrast fix
- Deal tools section, persona cards and hero bento accents now carry full dark theme colours, so headings, copy, inputs and numbers stay readable on the dark page. Stylesheets cache-busted on every page, contrast regression tests added.

## 2026-12-23 super build tools
- Counterparty gate with refusal record, exact terms approval guard with time window, and coalition brief pool with capped pro rata shares, in super.js with tests. Sample data included, mandate engine, dual approval and audit unchanged. New tools linked from every menu, words plus small arrows.

## 2026-12-23 fifth Arena review fixes
- Tamper proof toggle demo on Verify: audit, manifest and deal toggles edit copies, verification visibly FAILS with stored and recomputed hashes and the mismatch named, toggle off passes again, originals untouched, proof stated.
- CSV and JSON brief ingestion on Brief: paste or upload up to 256 KB and 100 rows, local parsing, field mapping with aliases, per row and per field errors, valid rows apply individually, unknown fields warn, private limit fields reject the row with the value never kept or echoed. Sample files at samples/brief-sample.csv and samples/brief-sample.json.
- Transparency log anchor PREPARED only on Verify: domain separated Merkle root over audit entries, signed note style checkpoint format, anchor payload prepared and downloadable but not published, inclusion proofs verified locally, anchored claims without an external receipt refused. Not anchored live.
- Tests 78 to 88. 

## 2026-12-23 fourth Arena review fixes
- Zero dependency independent verifier at verifier/verify.mjs, Node standard library only, no FairTable code imported. Recomputes bundle, receipt, sheet, audit, manifest and payment hashes, Ed25519 signature, JWKS bytes, kid and pinned fingerprint. Refuses settled claims. Self test and CLI exit codes.
- Public key and JWKS endpoint at api/public-key, plain JWKS form, well known rewrite after deployment, kid as key fingerprint, ephemeral key labelled and no-store, configured key cacheable. Verify page section fetches and pins.
- Payment rail attestation prepared. Dual approval required, deterministic transfer_id in the memo field, milestone memos, deep link verify.html#payment-<transfer_id>, no account details, rail connection on the roadmap, no settlement claimed.
- Property based fuzzing over 10,000 generated configs, seed 20261224, 56,655 checks, committed report and log, CI workflow running tests, verifier self test and fuzz with log upload, report page with live chunked run.
- Tests 70 to 78. 

## 2026-12-23 third Arena review fixes
- Client side signed manifest verification with WebCrypto Ed25519 on Audit, pinned fingerprint check, tamper a copy demo, server route kept as cross check, unsupported browsers fail closed.
- Corpus transparency expansion on Invariants: attack class, generator, oracle and not covered per invariant, coverage by attack class, reproduce steps, exportable self hashed report.
- Race proofs: 186 interleavings enumerated across consume, idempotency, attempt budget, approval and revoke ordering, zero violations, naive check then set counterexample kept visible.
- Token lifecycle state machine and revoke UI: state badge, countdown, event log without the token, paste to load with unverified claims, revoke then verify fails, clear from page labelled as not revoking.
- Tests 62 to 70. 

## 2026-12-23 second Arena review fixes
- Capability URL model with fragment only bearer grants, scoped claims, attenuation that only narrows, expiry, revocation and single use. Demo issuer fenced to the sample deal and never grants approve:sheet.
- Adversarial corpus invariants page. Twelve invariants, 432 seeded cases by default, same corpus hash in browser and Node tests.
- Signed audit manifest with Ed25519 sign, export and verify. Ephemeral build key labelled when no configured key is set.
- Trace deep links per step on Judge and Arbiter, highlighted on arrival, hostile links refused.
- Concurrency and idempotency. Parallel negotiate retries replay one attempt, single use consumption succeeds once, attempt reservations cap under parallel calls, approval replay is a no op.
- Tests 50 to 62. 

## 2026-12-23 review upgrade
- Server sealed mandate arbiter API, sealed tokens only in browser.
- Live negotiation room, explainable engine, counterfactual simulator.
- Evidence provenance and duplicate checks.
- Audit event verification, tamper test, receipt export, sheet history.
- Creator peer exchange page with consent and origin checks.
- Tests 37 to 42.

## 2026-12-23 9.8 review fixes
- Agent trace with timestamps, status and sample or live labels on Arbiter and judge step 1.
- Full salted SHA-256 commitment proof tool on Audit, sample proof, server returns salt only to sealing side, salt never stored or exported.
- Judge flow appendix page, three steps one click each, linked from Home and every menu.
- Adversarial evidence refusals with reasons and probing guard demo on Checks.
- Audit verify strengthened per event, tamper demo on a copy, pasted receipt verification.
- Tests 42 to 50. 

## Super feature cycle, 23 Dec 2026

Blind midpoint and rights pricer added. Sealed limits never shown, rights priced as open lines, sample data only. See RESEARCH-CYCLE-2026-12-23.md for rubric, competitors, proof and writeup notes.

## Super build 2026-12-24

Usage rights estimator and deadline feasibility check added under Deal tools. Mint identity kept, menu set dark green on every page. Menu links and Escape close the panel and reset aria. Three floating 3D SVG icon tiles added to the first mobile screen, reduced motion respected. Assets cache bust with ?v=super1224. Ready.

- 2026-12-24 reviewfix: dark 44px burger with X close, stray typing caret removed, super deal tools bento visible in first mobile screen, cache bust reviewfix1224.

## 2026-12-24 typing writeup restored
- Hero phrase types and rotates: checks terms before price, seals private limits, approves the exact sheet. Caret aligned inline, reduced motion static full first phrase. Mint bento and dark burger preserved.

## 2026-12-24 image fix

Restored the missing brief import screenshot asset, widened it for mobile readability, cache-busted styles and image, and added a test that every local image source exists.
