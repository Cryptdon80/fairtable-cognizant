# FairTable

FairTable helps a small brand and an independent creator agree the whole deal, not just the price. A brand brief for five short product clips meets a creator offer. FairTable checks deliverables, format, captions, deadline, revisions, usage rights, payment milestones and portfolio evidence. A deterministic arbiter then returns a fair offer or no deal. Neither side sees the other side private limit. Nothing is accepted until a person approves the exact deal sheet.

Built for the Cognizant Open Agentic Web Challenge. Deadline 11 Jan 2027, 17:00 WAT. This folder is a local working prototype. It is not deployed and not submitted.

## The problem

Small brands hiring clip editors, designers or photographers usually negotiate in direct messages. Price gets agreed and the rest gets lost. Deadline, revision rounds, usage rights and payment milestones surface later as disputes. Neither side wants to reveal its limit, so both sides bargain blind and slowly.

A plain listing page cannot fix this. The fix needs both sides represented, terms checked against evidence, a price rule neither side can talk its way around, and one clear agreement a person approves.

## How it works

1. The brand enters a brief. Five clips, vertical format, captions, delivery in three days, one revision round, 30 days of paid social usage.
2. The brand sets a private maximum budget. It stays in the browser tab. It is never rendered in the creator view, the deal sheet, or the audit trail.
3. The creator offer carries its public terms and a private minimum. In this prototype both sides are simulated on one page so the boundary can be inspected. In the live version the creator minimum stays on the creator own site, behind the creator own action.
4. The evidence and terms checklist runs first. Missing or mismatched required terms block the deal before price is considered. A claim without a linked source is labelled unproven and is never presented as fact.
5. The arbiter is deterministic code in `core.js`. A language model may coordinate and explain. It does not set the price. If the private mandates overlap, the arbiter returns one fair offer inside both limits, rounded to a coarse band. If they do not overlap, it returns no deal. Neither result contains either private limit.
6. Identical terms can be run at most three times. This limits probing for the other side limit through repeated runs.
7. A fair offer becomes a versioned deal sheet with price, deliverables, deadline, revisions, usage rights, milestone split and evidence labels. Approval binds to the sheet fingerprint. Changing any term changes the fingerprint and needs fresh approval.
8. Every step lands in an audit trail. Private mandate keys are stripped before anything is logged.

Three sample paths are built in for judges. Try the sample deal, see a no deal, and see missing terms block. Sample data is disclosed as sample data. The demo mandate figures in the presets are public demo values, not real limits. Figures a person types stay local to the tab.

## Run it

Open `index.html` in a browser. No build step and no dependencies. Any static file server works too:

```bash
python3 -m http.server 4173
# then open http://localhost:4173
```

Run the tests with Node:

```bash
node --test tests/core.test.mjs
# or
npm test
```

## Interface

One metaphor runs through the page: the deal table and its paper deal slip. The hero puts both sides at a dark table with a dotted grid, a mono proof pill that states the prototype limits up front, and a paper deal slip with dotted leader lines summarising the brief, the checks, the private limits that are not shown, the arbiter and human approval. A personas strip names all three roles in the demo: the sample brand, the sample creator and the arbiter as deterministic code. The failure paths stay visible in the hero, with preset buttons for a no deal and for missing terms blocking before price.

On desktop the top bar carries a sleek inline nav (Brief, Offer, Checks, Arbiter, Deal sheet, Audit) and one sample deal call to action. On mobile the top bar holds only the logo on the left and a hamburger button on the right. The hamburger opens a full overlay menu with the same links, a large sample deal button and the sample data note. It closes on link tap, on Escape and on resize to desktop width, and it locks page scroll while open. There is no sign in anywhere in the prototype.

The deal sheet itself is styled as the same paper slip, with dotted leader rows, a version and fingerprint header, and approve and reject actions bound to that exact version. Screenshots of the mobile and desktop layouts are in `screenshots/`.

## Deploy

This is a static site with no build step. Either route works:

- GitHub Pages: push this folder to a repository, then in the repository settings enable Pages from the branch and folder that contain `index.html`. The site is served as plain static files.
- Vercel: import the repository, choose the Other framework preset, leave the build command empty and set the output directory to the folder that contains `index.html`. The included `vercel.json` only sets clean URLs and two security headers.

Deploying the prototype does not make it conformant. See the honest limits and the official spec section below before making any conformance claim.

The tests cover a deal inside both mandates, determinism, equal mandates, no deal without revealing either figure, missing mandates, private limit non disclosure in side views, sanitized objects and the audit trail, missing and mismatched terms blocking negotiation and the deal sheet, evidence labelling, milestone totals, approval bound to the sheet fingerprint, tamper detection, rejection, and the attempt limit.

## Files

- `index.html` is the mobile first interface. Inline SVG icons only, plus `logo.svg` as the brand mark and favicon.
- `styles.css` is the styling. No framework. One main accent (deep green) with gold reserved for the mechanism highlight and the deal slip.
- `logo.svg` is the original FairTable mark: a rounded gradient tile with a level table, two pans and a gold spark at the fair offer point.
- `app.js` wires the interface to the core. Private mandates are read at run time and never rendered elsewhere.
- `menu.js` wires the mobile hamburger overlay and the top bar and menu sample shortcuts. It does not touch negotiation behaviour.
- `llms.txt` is a machine readable summary of the prototype, its limits and its files.
- `package.json` holds the test and local server scripts. There are no dependencies.
- `vercel.json` holds static hosting settings for Vercel. `LICENSE` is MIT and `.gitignore` covers local tooling output.
- `screenshots/` holds mobile and desktop captures of the current interface.
- `core.js` is pure logic with no DOM, network or model calls. Brief validation, terms and evidence checks, the deterministic arbiter, attempt limiting, side views, deal sheet, decision, fingerprint verification and the audit trail.
- `tests/core.test.mjs` is the Node test suite for `core.js`.
- `agent-manifest.json` is a draft manifest describing the agent roles, the deterministic arbiter tool, and typed actions with effect labels and human confirmation on writes.

## Design identity

Seesaw level editorial gallery, original to FairTable. Bone ground, ink grotesk with italic serif, cobalt and vermilion only. Signature moment: the sealed limits seesaw beam, two hidden mandates balancing on one level price. No dark green, dotted grid, paper slip or sticky note styling from the earlier build.

## Honest limits

- Sample brand and sample creator only. No real marketplace, payment, escrow, identity verification or legal guarantee.
- Approving a deal sheet records the decision. It does not move money.
- A private mandate in this demo is a browser value that is never rendered to the other side view. That is a private mandate boundary, not cryptographic sealing. Do not describe it as sealed.
- Any fair offer figure leaks some information when combined with your own limit. Coarse banding and attempt limits reduce that. They do not remove it.
- Evidence labels depend on linked sources. A verified label in the sample points at a placeholder portfolio link.

## What still needs the official spec and a live URL

This prototype does not yet claim Open Agentic Web conformance. The following pieces still need the official specification, a public deployment, and the repo conformance checker run against the live URL before any conformance claim is made:

- The exact `agent-manifest.json` format from the specification. The draft here describes intent and must be rewritten to the official schema.
- The resolved `.network.json` file describing the agent network, published at the location the spec requires.
- The browser runtime that runs the network, plus any bridge files the spec requires.
- CORS headers for the public agent files so other agents can fetch them cross origin.
- A model and key configuration interface. Visitors bring their own key. The key goes only to the chosen model router. Test with a small model and a stronger model, and state any model requirement on the site.
- A separate creator peer site with its own manifest, network file, runtime and offer actions, so cross site discovery and consent are real and not simulated on one page.
- Peer connection consent before any cross site call, and confirmation before any write action, wired to the real actions.
- Registered site actions with the official schema and effect label format.
- Private context controls in the runtime, deny by default, so mandates cannot enter model context or public instructions.
- A clean PASS from the official conformance checker against the live URL, with a real model request and not only a files only pass.
- The site kept live and free through the judging period, a public demo video under two minutes with real voice, screenshots, and the Devpost description mapped to each rubric criterion.

## Next step

Deploy this prototype to a public URL early, then build the spec pieces in order. Manifest and network file first, runtime and bring your own key next, creator peer site and consent after that. Run the conformance checker after each piece lands, not at the end.
