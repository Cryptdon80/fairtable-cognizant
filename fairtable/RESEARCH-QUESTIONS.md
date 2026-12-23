# FairTable research questions and implementation answers

Prepared 23 Dec 2026 WAT for the Cognizant Open Agentic Web Challenge.
Deadline: 11 Jan 2027, 17:00 WAT.

FairTable is a deal room where a small brand and an independent creator agree
price, deliverables, deadline, revisions, usage rights, exclusivity, source
files, feedback window, milestones and exit terms. Neither side sees the other
side private limit. Deterministic code sets the price. Both people approve the
same deal sheet fingerprint.

## Questions judges and users should ask

### 1. Why agents, not a form or marketplace?

A form collects fields. It does not represent both sides, discover a peer,
check evidence, block missing rights, negotiate inside private mandates, or
issue one exact agreement. FairTable's value is the closed loop: brief, peer
offer, evidence and terms check, deterministic arbiter, path to deal, dual
approval, hash chained audit.

Implemented: one sample journey plus no deal and missing terms failure paths.
Internal only. This research guides what the website needs. It is not displayed as a section on the website. Each answer is implemented as a working control on the page.

### 2. How private is a private mandate if both sides are simulated on one page?

Honest answer: this prototype simulates both sides, so it cannot prove the
production boundary. It now reduces same page exposure. On run, both figures
lock in memory, clear from the password fields, and are represented publicly
only by salted SHA-256 commitments. Side views, deal sheet and audit never
render either figure.

Production answer: the creator minimum stays behind an authenticated action on
the creator own origin. The brand maximum stays with the brand agent. Only the
arbiter receives the values it needs. Public network JSON contains neither.

Implemented: mandate lock, field clearing, salted commitments, sanitized side
views and audit, private key tests.

### 3. Can a side probe for the other limit by changing terms?

Yes, that was a real weakness. Identical terms had a limit, but changing one
term reset the budget. That allows repeated probing.

Implemented: 3 runs on identical terms and 6 total runs for the same brand and
creator pair across term changes. Blocked term checks do not consume price
attempts. The pair budget does not reset when deadline, usage or scope changes.

Remaining risk: a determined attacker with fresh identities could still probe
across accounts. Production needs authenticated pair identity, rate limits and
abuse controls server side.

### 4. Why is the price fair, and who sets it?

A language model does not set it. Cognizant's deterministic arbiter guidance
uses an immutable buyer mandate, a sealed seller bid, coded rules, and a
separate human approval before settlement. With equal bargaining weight, the
midpoint is the equal surplus split.

Implemented: deterministic equal surplus midpoint, then coarse banding to a
figure strictly inside both mandates where the overlap allows. The published
offer does not hand back either exact limit except when both mandates are the
same figure. No deal returns no figure and no gap size.

### 5. What if there is no deal?

A no deal is a valid result. FairTable must not talk either side into a bad
deal, and it must not reveal how far apart the mandates are.

Implemented: Path to a deal panel. It suggests scope and rights trades only:
fewer items, more delivery time, shorter paid usage, tighter revisions, or
narrower exclusivity. Each suggestion names the tradeoff. None reveals the
price gap.

### 6. How do we know portfolio evidence is real?

A link alone proves very little. The old build labelled a sample portfolio
link as verified. That was wrong.

Implemented: evidence now has three honest states.

- Linked: an HTTPS source was supplied, but ownership and claim are not
  independently verified.
- Verified: HTTPS source, named source type, ownership checked, and check date
  are all present.
- Unproven: supplied claim or no usable source.

Sample and placeholder links can never be verified and are removed from the
deal sheet as evidence links.

### 7. Which contract terms cause disputes after price is agreed?

Creator deal disputes usually come from usage scope, exclusivity, revision
scope, source files, feedback timing, payment triggers and exit terms, not
only price.

Implemented checks before price:

- Deliverable count and format
- Captions
- Delivery deadline
- Revision rounds
- Usage period and type
- Category exclusivity days
- Editable source files
- Feedback window for one consolidated list
- Cancellation and exit terms
- Named payment milestones that total 100 percent
- Evidence labels

Missing or mismatched required terms block negotiation and block the deal
sheet.

### 8. Who agrees, and to exactly what?

One approval is not a deal. The old build let the brand approve alone.

Implemented: brand and creator each approve or reject the same SHA-256 deal
sheet fingerprint. One approval stays pending. Both approvals approve the
sheet. Either rejection closes that version. Identical terms keep one
fingerprint across versions, so rerunning the same terms does not wipe an
approval. Any term or price change creates a new fingerprint.

### 9. Can the audit record be edited later?

The old audit trail was ordered but not tamper evident.

Implemented: append only hash chained audit entries with timestamps. Each
entry links to the previous hash. Editing an old summary breaks verification.
Private mandate keys are stripped before logging.

### 10. Is FairTable officially conformant yet?

No. Do not claim it.

Local artifacts exist: manifest, network files, links, well known manifest,
peer consent, BYOK placeholder, zero key sample, CORS configuration and a
local conformance panel.

Official Stage 1 still needs:

- Official MVP Profile 0.3 artifact shape
- Browser runtime and chat surface that runs the network on a model
- Real BYOK provider route, with the visitor key sent only to the router
- Registered site actions and action bridge
- Creator peer on its own origin
- Grounded capability call and confirmation before irreversible action
- `conformance/check_site.mjs` run against the live HTTPS URL
- Demo under two minutes with DoN real voice

The official checker is the same script judges run after submissions close.
Local checks passing is useful proof of hygiene, not a conformance pass.

## Rubric mapping

Technological Implementation:
deterministic arbiter, mandate commitments, pair probing budget, evidence
classifier, dual approval fingerprint, hash chained audit, peer consent,
public artifacts, tests. Official runtime and checker remain the main gap.

Design:
Kwara fintech dashboard mechanism for finance, typing write up, modern line
icons, small hamburger far right, no circle around the sun, dark mode, path to
deal panel and approval cards.

Potential Impact:
small brands and independent creators get complete terms before work starts,
without revealing private limits or depending on one closed marketplace.

Quality of the Idea:
agents coordinate and check, code decides price, people approve the exact
sheet. The refusal paths are part of the product: missing terms block, no deal
stays no deal, sample evidence stays unproven, one approval stays pending.

## Sources checked

- Cognizant Open Agentic Web repository and MVP Profile 0.3:
  https://github.com/cognizant-ai-labs/agentic-web
- Official conformance guide in that repository:
  https://github.com/cognizant-ai-labs/agentic-web/blob/main/conformance/README.md
- Cognizant deterministic arbiter guidance:
  https://www.cognizant.com/us/en/ai-lab/blog/deterministic-arbiter-agentic-marketplace
- Agent negotiation on the Open Agentic Web:
  https://genllm.net/us/en/ai-lab/blog/ai-agent-negotiation-open-agentic-web
- Creator contract clause research:
  https://www.aibolg.com/en/news/ops-kol-contract-clauses
- Creator deal clarity dimensions:
  https://blackx.app/clarity-score/methodology
- Existing FairTable research:
  `../RESEARCH.md`

## Next implementation order

1. Deploy this build and verify live sample deal, no deal, missing terms,
   dual approval, mandate clearing, dark mode and mobile layout.
2. Migrate artifacts and runtime to official MVP Profile 0.3.
3. Split creator peer to its own origin.
4. Wire real BYOK through Otari or another browser allowed OpenAI compatible
   router. Never forward the visitor key to the peer.
5. Run official `check_site.mjs` on the live URL and fix every FAIL.
6. Record the under two minute demo with DoN real voice.
7. Submit early, then keep improving only where the rubric earns points.
