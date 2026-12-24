# FairTable

FairTable helps a small brand and an independent creator agree the whole deal, not just the price. A brand brief for five short product clips meets a creator offer. FairTable checks deliverables, format, captions, deadline, revisions, usage rights, payment milestones and portfolio evidence. A deterministic arbiter then returns a fair offer or no deal. Neither side sees the other side private limit. Nothing is accepted until brand and creator both approve the exact deal sheet fingerprint.

Built for the Cognizant Open Agentic Web Challenge. Deadline 11 Jan 2027, 17:00 WAT. This folder is a local working prototype with Open Agentic Web artifacts and a local conformance panel. This upgrade is not deployed and not submitted, and it has not been verified against the official conformance checker.

## The problem

Small brands hiring clip editors, designers or photographers usually negotiate in direct messages. Price gets agreed and the rest gets lost. Deadline, revision rounds, usage rights and payment milestones surface later as disputes. Neither side wants to reveal its limit, so both sides bargain blind and slowly.

A plain listing page cannot fix this. The fix needs both sides represented, terms checked against evidence, a price rule neither side can talk its way around, and one clear agreement a person approves.

## How it works

1. The brand enters a brief. Five clips, vertical format, captions, delivery in three days, one revision round, 30 days of paid social usage.
2. The brand sets a private maximum budget. On run it locks in memory, clears from the field, and leaves only a salted SHA-256 commitment. It is never rendered in the creator view, the deal sheet, or the audit trail.
3. The creator offer carries its public terms and a private minimum. In this prototype both sides are simulated across the Brief and Offer pages in one browser tab session so the boundary can be inspected. Private figures are sealed by the server arbiter API when reachable. The browser tab stores sealed tokens and commitments only. In the live version the creator minimum stays on the creator own site, behind the creator own action.
4. The evidence and terms checklist runs first. Deliverables, format, captions, deadline, revisions, usage, exclusivity, source files, feedback window, cancellation terms and milestones are checked. Missing or mismatched required terms block the deal before price is considered. A link alone is labelled linked, not verified. Verified needs HTTPS source type, ownership check and check date. Sample links are never verified.
5. The arbiter is deterministic code in `core.js`. A language model may coordinate and explain. It does not set the price. If the private mandates overlap, equal surplus splitting and coarse banding return one fair offer strictly inside both limits where possible. If they do not overlap, it returns no deal and a path to deal panel suggests scope or rights trades without revealing the gap.
6. Identical terms can be run at most three times, and the same brand and creator pair gets six total runs across term changes. Changing terms does not reset the probing budget.
7. A fair offer becomes a versioned deal sheet with price, deliverables, deadline, revisions, usage rights, exclusivity, source files, feedback window, cancellation terms, milestone split and evidence labels. Brand and creator both approve the same SHA-256 fingerprint. One approval stays pending. Changing any term changes the fingerprint and needs fresh approval.
8. Every step lands in a hash chained audit trail. Private mandate keys are stripped before anything is logged. Editing an old entry breaks verification.

Three sample paths are built in for judges. Try the sample deal, see a no deal, and see missing terms block. Sample data is disclosed as sample data. The demo mandate figures in the presets are public demo values, not real limits. Figures a person types stay local to the tab.

## Run it

Open `index.html` in a browser. No build step and no dependencies. Any static file server works too:

```bash
python3 -m http.server 4173
# then open http://localhost:4173
```

Run the tests with Node:

```bash
node --test tests/core.test.mjs tests/artifacts.test.mjs
# or
npm test
```

## Interface

One metaphor runs through the page: the deal table and its paper deal slip. The hero puts both sides at a dark table with a dotted grid, a mono proof pill that states the prototype limits up front, and a paper deal slip with dotted leader lines summarising the brief, the checks, the private limits that are not shown, the arbiter and human approval. A personas strip names all three roles in the demo: the sample brand, the sample creator and the arbiter as deterministic code. The failure paths stay visible in the hero, with preset buttons for a no deal and for missing terms blocking before price.

On desktop the top bar carries a sleek inline nav (Brief, Offer, Checks, Arbiter, Deal sheet, Audit, Conformance) and one sample deal call to action. On mobile the top bar holds only the logo on the left and a hamburger button on the right. The hamburger opens a full overlay menu with the same links, a large sample deal button and the sample data note. It closes on link tap, on Escape and on resize to desktop width, and it locks page scroll while open. There is no sign in anywhere in the prototype.

The deal sheet itself is styled as the same paper slip, with dotted leader rows, a version and fingerprint header, and approve and reject actions bound to that exact version. Screenshots of the mobile and desktop layouts are in `screenshots/`.

## Deploy

This is a static site with no build step. Either route works:

- GitHub Pages: push this folder to a repository, then in the repository settings enable Pages from the branch and folder that contain `index.html`. The site is served as plain static files.
- Vercel: import the repository, choose the Other framework preset, leave the build command empty and set the output directory to the folder that contains `index.html`. The included `vercel.json` sets clean URLs, security headers and CORS for the public agent artifacts.

Deploying the prototype does not make it conformant. See the honest limits and the official spec section below before making any conformance claim.

The tests cover a deal inside both mandates, determinism, equal mandates, no deal without revealing either figure, missing mandates, private limit non disclosure, SHA-256 and mandate commitments, evidence honesty, contract clause blocking, milestone validation, dual approval bound to the sheet fingerprint, audit tamper detection, rejection, identical term limits and the pair probing budget.

## Files

- Own pages, mobile first: `index.html` home, then `brief.html`, `offer.html`, `checks.html`, `arbiter.html`, `deal-sheet.html`, `audit.html`, `trust.html` and `conformance.html`. One deal is carried page to page in tab session storage. Inline SVG icons only, plus `logo.svg` as the brand mark and favicon.
- `styles.css` is the styling. No framework. One main accent (deep green) with gold reserved for the mechanism highlight and the deal slip.
- `logo.svg` is the original FairTable mark: a rounded gradient tile with a level table, two pans and a gold spark at the fair offer point.
- `app.js` wires the interface to the core. Private mandates are read at run time and never rendered elsewhere.
- `menu.js` wires the mobile hamburger overlay and the top bar and menu sample shortcuts. It does not touch negotiation behaviour.
- `llms.txt` is a machine readable summary of the prototype, its limits and its files.
- `package.json` holds the test and local server scripts. There are no dependencies.
- `vercel.json` holds static hosting settings for Vercel. `LICENSE` is MIT and `.gitignore` covers local tooling output.
- `screenshots/` holds mobile and desktop captures of the current interface.
- `core.js` is pure logic with no DOM, network or model calls. Brief validation, evidence classification, terms checks, deterministic arbiter, pair attempt limiting, path to deal, side views, dual approval deal sheet, SHA-256 fingerprint verification and hash chained audit trail.
- `tests/core.test.mjs` is the Node test suite for `core.js`.
- `agent-manifest.json` describes front_man and the other agent roles, the deterministic arbiter tool, typed actions with effect labels, peer policy, the BYOK placeholder router and zero key judge mode.
- `fairtable.network.json` is the resolved data only brand agent graph. Agent definitions are inline, every edge and action reference resolves, and no private mandate or key is in the file.
- `creator.network.json` is the resolved data only sample creator peer graph with public offer terms only. It is a local sample file for judge mode. In production the creator peer lives on the creator own origin.
- `links.json` lists the public artifacts. `.well-known/agent-manifest.json` is the well known copy of the manifest.
- `conformance.js` runs the local conformance panel checks, the peer consent dialog flow and the session only BYOK field. The creator peer is only read after consent. Declining makes no call.

## Design identity

Seesaw level editorial gallery, original to FairTable. Bone ground, ink grotesk with italic serif, cobalt and vermilion only. Signature moment: the sealed limits seesaw beam, two hidden mandates balancing on one level price. No dark green, dotted grid, paper slip or sticky note styling from the earlier build.

## Honest limits

- Sample brand and sample creator only. No real marketplace, payment, escrow, identity verification or legal guarantee.
- Approving a deal sheet records the decision. It does not move money.
- A private mandate is sent once over HTTPS to `api/mandate`, sealed with AES-256-GCM, and only a sealed token plus salted commitment return. `api/negotiate` opens both tokens server side and returns only the public outcome. Set `FAIRTABLE_SEAL_SECRET` in production so tokens survive across function instances. Without the API, a labelled local fallback holds figures in memory only. This is still not authenticated production sealing. In production each mandate belongs behind an authenticated action on its owner own origin.
- Any fair offer figure leaks some information when combined with your own limit. Coarse banding and attempt limits reduce that. They do not remove it.
- The sample portfolio link is labelled linked sample and unproven. Verified evidence needs HTTPS source type, ownership check and check date.

## Conformance artifacts and honest status

Published locally in this folder:

- `agent-manifest.json` with front_man as entry agent, typed actions, peer policy, BYOK placeholder router and zero key judge mode.
- `fairtable.network.json`, a resolved data only brand agent graph.
- `creator.network.json`, a resolved data only sample creator peer graph with public offer terms only.
- `links.json` and `.well-known/agent-manifest.json`.
- A visible Conformance panel in the page that fetches the manifest, network, links and well known artifact and shows pass, waiting or fail for each local check.
- A peer consent dialog before any creator peer call. Declining or closing it makes no call. Peer policy defaults to deny and denies private mandates.
- BYOK as a session only placeholder. No key is in any artifact, no provider endpoint is wired, and the sample deal needs no key and no sign in.
- CORS headers for the public artifacts in `vercel.json`, ready for deployment.

Not verified and not claimed:

- No run against the official Open Agentic Web conformance checker. Local checks passing is not official conformance.
- The exact official schema for the manifest, network file, runtime and bridge files still needs checking against the official specification on a live URL.
- The creator peer is a disclosed sample local file, not a separate live creator site with its own origin yet.
- The LLM router has no provider endpoint wired. A pasted key stays in session storage and is not sent anywhere by this prototype.
- A real model request, the live URL kept free through judging, a demo video under two minutes with real voice, and the Devpost description mapped to each rubric criterion are still outstanding.

## Next step

Deploy this build to a public URL, then run the official conformance checker against the live URL and fix what it flags. After that, split the creator peer onto its own origin and wire a real BYOK provider route, then run the checker again with a real model request.

## Review upgrade, 2026-12-23

A top model review of the live build scored concept 9/10 and production readiness 3/10. Implemented from that review:

- Server sealed mandates. `api/mandate` and `api/negotiate` are Vercel serverless functions. Raw figures are never stored in tab storage, never returned, never logged by the app. A storage leak found in testing, sample figures in stored fields, was fixed and regression checked in a real browser.
- Mandate-Constrained Fair Offer Engine. Formula, guarantees and non guarantees are stated on the Arbiter page. Equal surplus midpoint, coarse 5,000 band strictly inside both mandates, evidence labelled for trust and does not set price.
- Live negotiation room. Agent status plus event timeline on the Arbiter page.
- Interactive counterfactual simulator. Deliverables, usage, revisions and exclusivity sliders, public terms only.
- Evidence provenance set checks. Duplicate claim and source detection, source host, ownership, source type, check date and freshness. Verified still requires all checks.
- Independent audit verification. Verify every event, tamper test on a copy, exportable verifiable receipt JSON, deal sheet version history and sheet receipt export.
- Creator peer exchange page. Discovery, consent, revocation, origin checked postMessage public terms exchange and response validation. Host `creator-peer.html` on a separate creator origin for an independent agent proof. Same origin use is labelled a demo.
- Tests cover the five judge scenarios, sealed tokens, server negotiation, audit tamper, receipt verification, evidence duplicates and simulator. 42 tests pass.

Still not claimed: official conformance, live A2A transport, authenticated production mandates, payment, escrow, identity or legal guarantee. Next: deploy, set `FAIRTABLE_SEAL_SECRET`, host creator peer on its own origin, run official checker, record demo with real voice.

## 9.8 review fixes, 2026-12-23

Implemented from the Arena review, toward 9.8. Not claimed as 9.8 achieved.

- Agent trace on the Arbiter page and in judge step 1. Discovery, consent, evidence, terms, arbiter and human approval as separate steps, each with timestamp, status and an honest simulated or real label. Sample discovery and consent say simulated. Terms, evidence labels and the deterministic arbiter say real. Server runs say sealed tokens only, local fallback says local.
- Commitment proof on the Audit page. Full salted SHA-256 commitments, a local create and verify tool with match and mismatch, and a one click sample proof. The figure is cleared after use, never sent by the tool, never stored, never logged and never rendered. `api/mandate` now returns the full commitment and its salt only to the side that sealed it. The salt is kept in memory only, never stored or exported, because salt plus commitment can be used to guess round figures.
- Judge flow appendix at `judge.html`, linked from Home and every menu. Step 1 sample deal with trace, step 2 no deal plus missing terms block, step 3 privacy, adversarial evidence and audit verify. One click each, deep links from Home run the named step, no sign in, sample data labelled.
- Adversarial evidence on the Checks page and judge step 3. Forged verified claims, duplicates, stale verified checks, mismatched source hosts, another creator evidence, future check dates and non HTTPS sources are refused or downgraded with visible reasons, labelled unproven and never raise the price. A probing guard demo in isolated sample state shows the fourth identical run refused, and term changes do not reset the pair budget.
- Audit verify strengthened. Every event is checked for sequence, chain link, entry hash, type and summary, valid timestamp, no private mandate keys and no repeated hash. Empty logs fail. Tamper demo runs on a copy and shows per event results while the real audit still verifies. Exported receipts verify locally, and a pasted receipt can be verified on the Audit page: receipt hash, issued time, sheet fingerprint, audit chain event by event, both commitments present, no private mandate keys.
- Tests 42 to 50, including trace labels, commitment match and mismatch, server salt handling, judge steps without raw mandates, adversarial verdicts, probing refusal and receipt tamper cases.

Still blocking a 9.8 claim: an independent origin creator peer, the official conformance checker passing live, a real BYOK model route, and a demo video with DoN real voice. Official conformance, live A2A transport, payment and escrow remain not claimed.

## Second Arena review fixes, 2026-12-23

Implemented from the second Arena review. Not deployed in this pass and not claimed as a score achieved.

- Capability URL model. Grants carry audience, subject deal, scopes, expiry, capability id, single use and parent id, MACed server side with HMAC SHA-256 at `api/capability`. The token lives in the URL fragment only, because fragments are not sent to the server on page load. Query string tokens are refused. Child grants can only narrow scope, shorten expiry and tighten single use. They cannot change audience or subject or undo single use. The demo issuer is fenced to the disclosed sample deal, short lived, and never grants `approve:sheet`. Anyone holding a capability link can use its scope, so it is shared like a key.
- Adversarial corpus invariants page at `invariants.html`, linked from every menu. Twelve named invariants cover offer bounds, blocked terms, forged and duplicate evidence, audit and receipt tamper, probing caps, fingerprint bound approval, capability widening, hostile deep links, manifest binding and private key stripping. The default seeded corpus runs 432 generated cases live in the browser and in Node tests with the same corpus hash. Passing is evidence about generated cases, not a proof about every input.
- Signed audit manifest on the Audit page and at `api/audit-manifest`. The manifest binds audit head hash, event count, deal sheet fingerprint, both mandate commitments, issued time and expiry, then the server signs the canonical manifest with Ed25519. Export and pasted verification are wired. Without `FAIRTABLE_AUDIT_PRIVATE_KEY` an ephemeral prototype key signs and is labelled as such, and its fingerprint changes when the instance restarts. A signature proves integrity under a key. Signer identity needs the public key fingerprint pinned through a trusted channel.
- Trace deep links. Every trace step links to itself, for example `judge.html#step-1-trace-arbiter` and `arbiter.html#trace-approval`. The named step is highlighted on arrival. The parser allowlists page and step and refuses unknown steps and private fields in links.
- Concurrency and idempotency. `api/negotiate` accepts an `Idempotency-Key` header. Parallel retries with the same key and request replay one stored public response and consume one probing attempt. The same key with a changed request conflicts. Single use capability consumption and probing attempt reservation are synchronous check and set operations, tested under parallel calls. Repeating the same approval decision on the same fingerprint is a no op, and the opposite decision conflicts. The browser run button also guards against double clicks.
- Tests 50 to 62, including capability fencing and revocation, parallel single use consumption, corpus determinism, Ed25519 sign and tamper cases, configured key fingerprint stability, trace deep link attacks, parallel attempt reservation, idempotency ledger states and parallel negotiate retries.

Honest limits for this pass: capability minting is a demo issuer for the sample deal, not authenticated production authorization. Revoked and consumed capability ids, idempotency entries and attempt reservations live in one server instance. Production needs authenticated minting behind the owner action, a shared store with unique keys or transactions, a configured audit signing key with its fingerprint pinned elsewhere, and independent checkpoint storage. Official conformance, live A2A transport, an independent origin creator peer, payment and escrow remain not claimed.

## Third Arena review fixes, 2026-12-23

Implemented from the third Arena review. Not deployed in this pass and not claimed as a score achieved.

- Client side manifest verification. `verify-manifest.js` verifies the signed audit manifest in the reader browser with WebCrypto Ed25519: envelope shape with Ed25519 SPKI key and 64 byte signature enforced before WebCrypto is asked, manifest hash, canonical payload signature, recomputed public key fingerprint, stated fingerprint match, and an optional pinned fingerprint check on the Audit page. Nothing is uploaded for the browser check. Signing now auto verifies in the browser, pasted manifests verify in the browser first, the server route remains a labelled cross check, and a tamper a copy demo edits the audit count and shows verification failing. A browser without WebCrypto Ed25519 support reports unsupported and claims nothing as verified. Integrity under the carried key is not signer identity, and the page says pinning is what closes that gap. Tests include an attacker re-signing under their own key, caught only by the pinned fingerprint.
- Corpus transparency. The invariants page now expands every invariant with attack class, generator, pass oracle and what it does not cover, plus coverage by attack class, reproduce steps from the seed, a copyable corpus hash, and an exportable transparency report with a self hash that verifies in core and breaks if a count, seed or invariant name is edited after export. The not covered list is explicit: live network behaviour and the official checker, cross instance races, identity, payment and escrow, timing side channels, and device compromise.
- Race proofs. `core.runRaceProofs` enumerates 186 interleavings live on the invariants page and in Node tests: single use consumption exactly once, idempotency claim once then replay with changed request conflict, probing budget reservation cap, approve and reject ordering on one fingerprint, and revoke against verify or consume. Zero violations. The naive check then set counterexample double spends in 72 of 90 interleavings of three actors and stays visible, because that gap is what the atomic synchronous claim closes. Exportable proof report with a proof hash.
- Token lifecycle and revoke UI. One explicit lifecycle state machine in core: active, active child, not yet active, consumed, revoked, expired, malformed. Terminal rules, idempotent double revoke, revoke after consumption, and refusal to consume a reusable grant are tested. The invariants page shows state badge, expiry countdown and an event log that never contains the token, paste to load a token or fragment URL with payload claims marked unverified until the server MAC check, one click revoke then verify it fails, and clear token from page memory, paste box and address bar fragment, with clearing clearly labelled as not revoking.
- Tests 62 to 70, including WebCrypto client verification, attacker key substitution, unsupported browser fail closed, transparency export tamper, race interleaving counts and determinism, lifecycle transitions, paste parsing and full server verify, revoke, verify fails.

Honest limits for this pass: browser verification proves integrity under the carried key, not signer identity without a pinned fingerprint, and the ephemeral prototype key fingerprint still changes on instance restart. Race proofs are exhaustive only for the named actor counts inside one JavaScript server instance. Revoked and consumed ids still live in one instance. Production needs a configured audit key pinned through a trusted channel, authenticated capability minting, and a shared revocation and idempotency store. Official conformance, live A2A transport, an independent origin creator peer, payment and escrow remain not claimed.

## Fourth Arena review fixes, 2026-12-23

Implemented from the fourth Arena review. Not deployed in this pass and not claimed as a score achieved.

- Independent verifier. `verifier/verify.mjs` is one zero dependency file using only the Node standard library. It imports no FairTable code, so a bug in the app cannot talk it into a pass. It recomputes bundle, receipt, sheet, audit chain, manifest and payment hashes, verifies the Ed25519 signature over the canonical manifest payload, checks public key shape, recomputed fingerprint and kid, JWKS key bytes, an optional pinned fingerprint, payment preparation and memo binding, and refuses private mandate fields, account details and any settled claim. `verify.html#verifier` builds a disclosed sample bundle, signs it when the server API is reachable, verifies in the browser, and exports the bundle for offline verification. Exit codes are 0 pass, 1 failed check, 2 malformed command. Without `--pin`, integrity is proven and signer identity is not, and the verifier warns about that on every run.
- Public key and JWKS endpoint and page. `api/public-key` publishes the audit signing PEM, fingerprint, kid and JWKS together. `api/public-key?format=jwks` and, after deployment, `.well-known/jwks.json` publish the plain JWKS document. The kid is the SHA-256 fingerprint of the SPKI public key, so pinning and key selection are the same value. Signed manifest envelopes now carry the kid. Without `FAIRTABLE_AUDIT_PRIVATE_KEY` the published key is ephemeral per instance, labelled, served no-store, and changes on restart. With a configured key it may be cached for five minutes. `verify.html#public-key` fetches and displays the key, JWKS and pin.
- Payment rail attestation, prepared not settled. After brand and creator both approve the exact sheet fingerprint, `buildPaymentAttestation` prepares a bank transfer, mobile money or payment link memo instruction bound to the sheet, price and milestones. Status is `prepared-not-settled`, `settlementClaimed` is false for the whole attestation and every milestone, the deterministic `transfer_id` goes in the memo field, each milestone memo carries its suffix, and the deep link is `verify.html#payment-<transfer_id>`. A pending or one sided sheet is refused. No account details are collected, no rail is connected, FairTable initiates nothing, and settlement is never claimed. Settlement can only be read from the rail record carrying the transfer_id memo, checked outside FairTable. The deal sheet page links to the payment section.
- Property based fuzzing with CI logs and a report page. `runPropertyFuzz` generates 10,000 deal configs from seed 20261224, each reproducible from seed plus index, and checks nine named properties: arbiter bounds, determinism, privacy, terms gate, milestone sum, approval binding, audit tamper, payment prepared and capability attenuation. The committed run is 56,655 checks passed and 0 failed, with 5,956 deal, 2,044 no deal and 2,000 blocked outcomes. `npm run fuzz` writes `reports/fuzz-report.json` and `reports/fuzz.log` and exits 1 on failure. `.github/workflows/fairtable.yml` runs the tests, the verifier self test and the fuzz on Node 20, then uploads the log and report. `verify.html#fuzz` shows the committed report and can run the same 10,000 configs live in the browser, chunked with progress. Generated mandate figures are never written into the report or log.
- Tests 70 to 78, including verifier zero dependency and CLI exit codes, a real signed bundle verified offline, tamper and settled claim cases rehashed so they fail on their own checks, JWKS byte matching, ephemeral and configured key caching, payment refusal before dual approval, the full 10,000 config fuzz against the committed report hash, CI workflow wiring, and Verify in every menu with hamburger only mobile nav, small arrows and menu words within half the page.

Honest limits for this pass: the independent verifier proves integrity under a key, and signer identity only with a fingerprint pinned through a trusted channel. The ephemeral prototype key still changes on restart. The payment attestation is an instruction prepared for a rail outside FairTable, not a payment, escrow or settlement. Fuzz passing is evidence about generated configs, not a proof about every input. Official conformance, live A2A transport, an independent origin creator peer, authenticated production mandates and real settlement remain not claimed.

## Fifth Arena review fixes, 2026-12-23

Implemented from the fifth Arena review. Not deployed in this pass and not claimed as a score achieved.

- Tamper proof toggle demo at `verify.html#tamper`. Three toggles edit copies of the sample audit entry, audit manifest and deal sheet price. Verification reruns on each copy: toggle on reads FAIL with the stored hash beside the recomputed hash and the mismatch named, toggle off restores the untouched copy and reads PASS. Originals are never edited. Honest limit stated on the page: a hash check detects an edit only against a hash held from a trusted copy, and rewriting the record plus every copy of its hash defeats it.
- CSV and JSON brief ingestion at `brief.html#brief-import`. Paste or upload a CSV with a header row, a JSON brief object, a list, or a briefs list, up to 256 KB and 100 rows, parsed locally with nothing uploaded. Fields map to the brief form, common aliases are accepted, format and usage values are canonicalised, and errors are reported per row and per field while valid rows stay usable and can be applied individually. Unknown fields warn and are ignored. A private limit field such as buyerMax or maxBudget rejects that row and its value is never kept or echoed, so no private limit belongs in a shared brief file. Sample files live at `samples/brief-sample.csv` and `samples/brief-sample.json` and match the core sample constants byte for byte.
- Transparency log anchor, prepared only, at `verify.html#anchor`. `buildTransparencyCheckpoint` builds a domain separated SHA-256 Merkle tree over audit entries, a checkpoint in a signed note style text format binding tree size, Merkle root, audit head and sheet fingerprint, and the exact anchor payload a transparency log or public timestamp service would receive. Status is `prepared-not-anchored`, published and anchored are both false, and a checkpoint claiming anchored without an external anchor receipt fails verification. Inclusion proofs verify locally for any audit entry, including odd sized trees where an unpaired hash is promoted and the proof records that step. Nothing is published to any log, chain or timestamp service in this pass, so the checkpoint proves nothing about time or third party witnessing until the payload is anchored somewhere the reader can check independently.
- Tests 78 to 88, including each tamper toggle failing only its own row with a shown hash mismatch and passing again when off, originals untouched, quoted CSV and alias mapping, per row and per field import errors, private limit rejection with the value absent from the result, JSON forms, sample file parity, Merkle inclusion proofs for every leaf in trees of 1 to 8 entries, edited leaf refusal, prepared checkpoint verification, anchored claim refusal, and page wiring with menu rules preserved and no em dash.

Honest limits for this pass: the tamper demo uses disclosed sample data and copies in one tab. Brief import trusts the public terms a person pastes, it validates shape and ranges, not whether the brief is honest. The transparency anchor is prepared, not anchored live, and local inclusion proof verification does not create third party witnessing. Official conformance, live A2A transport, an independent origin creator peer, authenticated production mandates, real settlement and a live transparency log remain not claimed.

## Super build tools, 2026-12-23

Three deterministic tools in `super.js`, shown in the New tools section on the home page and linked from every menu. They sit beside the mandate engine, dual approval and audit trail and change none of them.

1. Counterparty gate. An unverified badge is refused even when cheapest, and a quote that rises past tolerance after it was offered is dropped with a refusal record shaped for the audit trail. The badge is a sample input. No real identity check runs.
2. Exact terms approval guard. Approval holds only while the current sheet fingerprint matches the approved fingerprint inside its time window. One changed figure invalidates it and both humans must approve again. The demo fingerprint is labelled demo. The real sheet fingerprint comes from `core.js`.
3. Coalition brief pool. Small brands pool one creator fee with separate caps and approvals. Shares are pro rata by cap, never past a cap, cent exact, and any shortfall is stated instead of spread.

Tests: `tests/super.test.mjs`, included in `npm test`. Sample data only, no payment, escrow or sign in added.

Reviewfix 2026-12-24: usage price estimator and delivery feasibility are linked from the first screen bento. Sample data only, no payment or escrow, private limits sealed.

Image fix, 24 Dec 2026: the brief import screenshot asset is included in the deploy package and every local image source is covered by tests/imagefix.test.mjs.
