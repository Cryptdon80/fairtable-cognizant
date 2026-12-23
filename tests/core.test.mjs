import test from "node:test";
import assert from "node:assert/strict";
import core from "../core.js";

const brief = {
  title: "Five product clips for a skincare launch",
  deliverableCount: 5,
  deliverable: "short product clips",
  format: "Vertical 9:16",
  captions: true,
  deadlineDays: 3,
  revisions: 1,
  usageDays: 30,
  usageType: "Paid social",
  exclusivityDays: 14,
  sourceFilesRequired: true,
  feedbackDays: 2,
  cancellationRequired: true
};

const offer = {
  creatorName: "Sample creator",
  service: "Short product clips with captions",
  deliverableCount: 5,
  format: "Vertical 9:16",
  captions: true,
  deliveryDays: 3,
  revisions: 1,
  usageDays: 30,
  usageType: "Paid social",
  exclusivityDays: 14,
  sourceFilesIncluded: true,
  feedbackDays: 2,
  cancellationTerms: "Either side may cancel before work starts. Completed milestones stay payable.",
  milestones: [
    { label: "On approval", percent: 40 },
    { label: "On delivery", percent: 60 }
  ],
  evidence: [
    {
      claim: "Portfolio of product clips",
      label: "verified",
      url: "https://portfolio.creator.example/work",
      sourceType: "portfolio",
      ownership: "verified",
      checkedAt: "2026-12-23"
    },
    { claim: "Fast turnaround on past brand work", label: "supplied", url: "" }
  ]
};

/* Distinctive private values that must never appear in any public output. */
const BUYER_MAX = 187654;
const SELLER_MIN = 123456;

function assertNoPrivateLeak(label, value) {
  const text = JSON.stringify(value);
  assert.ok(!text.includes(String(BUYER_MAX)), label + " leaked the brand maximum");
  assert.ok(!text.includes(String(SELLER_MIN)), label + " leaked the creator minimum");
  assert.ok(!text.includes("buyerMax"), label + " leaked the buyerMax key");
  assert.ok(!text.includes("sellerMin"), label + " leaked the sellerMin key");
}

test("deal: overlapping mandates produce a fair offer inside both limits", () => {
  const result = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN, currency: "NGN" });
  assert.equal(result.outcome, "deal");
  assert.ok(result.offer >= SELLER_MIN, "offer must respect the creator minimum");
  assert.ok(result.offer <= BUYER_MAX, "offer must respect the brand maximum");
  assert.equal(result.offer % 5000, 0, "offer is rounded to a coarse band");
  assertNoPrivateLeak("deal result", result);
});

test("deal: arbiter is deterministic for the same mandates", () => {
  const a = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  const b = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  assert.deepEqual(a, b);
});

test("deal: equal mandates still produce a deal at that figure", () => {
  const result = core.arbitrate({ buyerMax: 150000, sellerMin: 150000 });
  assert.equal(result.outcome, "deal");
  assert.equal(result.offer, 150000);
});

test("no deal: mandates that do not overlap return no deal and no figure", () => {
  const result = core.arbitrate({ buyerMax: 90000, sellerMin: SELLER_MIN, currency: "NGN" });
  assert.equal(result.outcome, "no-deal");
  assert.equal(result.offer, null);
  assert.ok(!JSON.stringify(result).includes(String(SELLER_MIN)));
  assert.ok(!JSON.stringify(result).includes("90000"));
});

test("no deal: missing mandates are invalid, never guessed", () => {
  assert.equal(core.arbitrate({ buyerMax: BUYER_MAX }).outcome, "invalid");
  assert.equal(core.arbitrate({ sellerMin: SELLER_MIN }).outcome, "invalid");
  assert.equal(core.arbitrate({}).offer, null);
  assert.equal(core.arbitrate({ buyerMax: -5, sellerMin: SELLER_MIN }).outcome, "invalid");
});

test("private limits: side views never carry the other side mandate", () => {
  const result = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  const creatorView = core.toCreatorView({ ...brief, buyerMax: BUYER_MAX }, result);
  const brandView = core.toBrandView({ ...offer, sellerMin: SELLER_MIN }, result);
  assertNoPrivateLeak("creator view", creatorView);
  assertNoPrivateLeak("brand view", brandView);
  assert.equal(creatorView.brief.deliverableCount, 5);
  assert.equal(brandView.creator.name, "Sample creator");
});

test("private limits: sanitize strips private keys at any depth", () => {
  const dirty = {
    buyerMax: BUYER_MAX,
    nested: { sellerMin: SELLER_MIN, keep: "yes" },
    list: [{ maxBudget: BUYER_MAX, keep: 1 }]
  };
  const clean = core.sanitizeForPublic(dirty);
  assertNoPrivateLeak("sanitized object", clean);
  assert.equal(clean.nested.keep, "yes");
  assert.equal(clean.list[0].keep, 1);
});

test("private limits: audit trail cannot record a mandate", () => {
  let log = [];
  log = core.appendAudit(log, {
    type: "negotiation",
    summary: "Arbiter returned a fair offer.",
    detail: { buyerMax: BUYER_MAX, sellerMin: SELLER_MIN, outcome: "deal" }
  });
  assertNoPrivateLeak("audit log", log);
  assert.equal(log[0].seq, 1);
  assert.equal(log[0].detail.outcome, "deal");
});

test("missing terms: incomplete offer blocks negotiation before price", () => {
  const incomplete = { ...offer, usageDays: null, usageType: "", revisions: null };
  const check = core.checkTerms(brief, incomplete);
  assert.equal(check.blocked, true);
  assert.ok(check.blockers.some((b) => b.startsWith("Usage rights")));
  assert.ok(check.blockers.some((b) => b.startsWith("Revisions")));

  const run = core.runNegotiation(
    core.createNegotiationState(), brief, incomplete,
    { buyerMax: BUYER_MAX, sellerMin: SELLER_MIN }
  );
  assert.equal(run.result.outcome, "blocked");
  assert.equal(run.result.offer, null);
  assertNoPrivateLeak("blocked result", run.result);
});

test("missing terms: no deal sheet is issued while terms are missing", () => {
  const incomplete = { ...offer, deliveryDays: null, milestones: [] };
  const result = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  const built = core.buildDealSheet(brief, incomplete, result, 1);
  assert.equal(built.ok, false);
  assert.ok(built.blockers.length >= 2);
});

test("missing terms: mismatched deadline and format block as well", () => {
  const late = { ...offer, deliveryDays: 9, format: "Landscape 16:9" };
  const check = core.checkTerms(brief, late);
  assert.equal(check.blocked, true);
  assert.ok(check.items.some((i) => i.key === "deadline" && i.status === "mismatch"));
  assert.ok(check.items.some((i) => i.key === "format" && i.status === "mismatch"));
});

test("evidence: unproven claims are labelled, verified claims keep their link", () => {
  const check = core.checkTerms(brief, offer);
  assert.equal(check.blocked, false);
  const rows = check.items.filter((i) => i.key.startsWith("evidence"));
  assert.equal(rows[0].status, "ok");
  assert.equal(rows[1].status, "unproven");

  const result = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  const built = core.buildDealSheet(brief, offer, result, 1);
  assert.equal(built.ok, true);
  assert.equal(built.sheet.evidence[0].label, "verified");
  assert.equal(built.sheet.evidence[1].label, "unproven");
  assert.equal(built.sheet.evidence[1].url, null);
});

test("deal sheet: milestones add up to the price and approval binds to the version", () => {
  const result = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  const built = core.buildDealSheet(brief, offer, result, 1);
  assert.equal(built.ok, true);
  const total = built.sheet.milestones.reduce((sum, m) => sum + m.amount, 0);
  assert.equal(total, built.sheet.price);
  assert.equal(built.sheet.status, "pending-approval");
  assertNoPrivateLeak("deal sheet", built.sheet);
  assert.equal(core.verifyDealSheet(built.sheet), true);

  const brandApproved = core.decideDealSheet(built.sheet, "approved", "brand");
  assert.equal(brandApproved.ok, true);
  assert.equal(brandApproved.sheet.status, "pending-approval", "one approval is not a deal");
  assert.equal(brandApproved.sheet.approvals.brand.status, "approved");
  assert.equal(brandApproved.sheet.approvals.creator.status, "pending");
  assert.equal(core.decideDealSheet(brandApproved.sheet, "approved", "brand").ok, false);

  const approved = core.decideDealSheet(brandApproved.sheet, "approved", "creator");
  assert.equal(approved.ok, true);
  assert.equal(approved.sheet.status, "approved");
  assert.equal(approved.sheet.decidedFingerprint, built.sheet.fingerprint);
  assert.equal(core.verifyDealSheet(approved.sheet), true);

  const tampered = { ...approved.sheet, price: approved.sheet.price + 1000 };
  assert.equal(core.verifyDealSheet(tampered), false);

  const again = core.decideDealSheet(approved.sheet, "rejected", "brand");
  assert.equal(again.ok, false, "a decided sheet cannot be decided again");
});

test("deal sheet: rejection is a clean final state", () => {
  const result = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  const built = core.buildDealSheet(brief, offer, result, 2);
  const rejected = core.decideDealSheet(built.sheet, "rejected", "brand");
  assert.equal(rejected.ok, true);
  assert.equal(rejected.sheet.status, "rejected");
  assert.equal(rejected.sheet.version, 2);
});

test("probing: identical terms hit an attempt limit", () => {
  let state = core.createNegotiationState();
  for (let i = 0; i < core.MAX_ATTEMPTS_PER_TERMS; i += 1) {
    const run = core.runNegotiation(state, brief, offer, {
      buyerMax: BUYER_MAX, sellerMin: SELLER_MIN
    });
    assert.equal(run.result.outcome, "deal");
    state = run.state;
  }
  const blocked = core.runNegotiation(state, brief, offer, {
    buyerMax: BUYER_MAX, sellerMin: SELLER_MIN
  });
  assert.equal(blocked.result.outcome, "attempt-limit");
  assert.equal(blocked.result.offer, null);
  assertNoPrivateLeak("attempt limit result", blocked.result);

  const changedTerms = { ...brief, deadlineDays: 5 };
  const fresh = core.runNegotiation(state, changedTerms, { ...offer, deliveryDays: 5 }, {
    buyerMax: BUYER_MAX, sellerMin: SELLER_MIN
  });
  assert.equal(fresh.result.outcome, "deal", "changed terms get a fresh budget");
});

test("brief validation catches an empty brief", () => {
  assert.equal(core.validateBrief(brief).ok, true);
  assert.equal(core.validateBrief({}).ok, false);
  assert.equal(core.validateBrief(null).ok, false);
  assert.equal(core.validateBrief({ ...brief, deliverableCount: 2.5 }).ok, false);
});

test("identity: SHA-256 and mandate commitments are stable and salted", () => {
  assert.equal(
    core.sha256Hex("abc"),
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
  );
  const one = core.mandateCommitment("brand", BUYER_MAX, "salt-one");
  const two = core.mandateCommitment("brand", BUYER_MAX, "salt-two");
  assert.equal(one.length, 16);
  assert.notEqual(one, two);
  assert.ok(!one.includes(String(BUYER_MAX)));
});

test("price: banded offer does not hand back either exact limit", () => {
  const result = core.arbitrate({ buyerMax: 182500, sellerMin: 127500 });
  assert.equal(result.outcome, "deal");
  assert.notEqual(result.offer, 182500);
  assert.notEqual(result.offer, 127500);
  assert.equal(result.offer % 5000, 0);
  assert.match(result.priceRule, /Equal surplus/);
});

test("evidence: a sample or self labelled link is never verified", () => {
  const sample = core.classifyEvidence({
    claim: "Portfolio", label: "verified", url: "https://example.com/portfolio",
    sourceType: "sample", ownership: "verified", checkedAt: "2026-12-23"
  });
  assert.equal(sample.label, "linked");
  assert.equal(sample.status, "unproven");
  assert.equal(sample.url, null);

  const linked = core.classifyEvidence({
    claim: "Portfolio", label: "verified", url: "https://creator.test/work"
  });
  assert.equal(linked.label, "linked");
  assert.equal(linked.status, "unproven");
});

test("contract clauses: exclusivity, source files, feedback and exit block when missing", () => {
  const incomplete = {
    ...offer,
    exclusivityDays: null,
    sourceFilesIncluded: null,
    feedbackDays: null,
    cancellationTerms: ""
  };
  const check = core.checkTerms(brief, incomplete);
  assert.equal(check.blocked, true);
  for (const key of ["exclusivity", "source-files", "feedback-window", "cancellation"]) {
    assert.ok(check.items.some((item) => item.key === key && item.status === "missing"), key);
  }
});

test("probing: changing terms does not reset the pair budget", () => {
  let state = core.createNegotiationState();
  for (let i = 0; i < core.MAX_TOTAL_ATTEMPTS; i += 1) {
    const changedBrief = { ...brief, deadlineDays: 3 + i };
    const changedOffer = { ...offer, deliveryDays: 3 + i };
    const run = core.runNegotiation(state, changedBrief, changedOffer, {
      buyerMax: BUYER_MAX, sellerMin: SELLER_MIN
    });
    assert.equal(run.result.outcome, "deal", "run " + (i + 1));
    state = run.state;
  }
  const blocked = core.runNegotiation(
    state,
    { ...brief, deadlineDays: 30 },
    { ...offer, deliveryDays: 30 },
    { buyerMax: BUYER_MAX, sellerMin: SELLER_MIN }
  );
  assert.equal(blocked.result.outcome, "attempt-limit");
  assert.equal(blocked.totalAttemptsUsed, core.MAX_TOTAL_ATTEMPTS);
  assertNoPrivateLeak("pair attempt limit", blocked.result);
});

test("path to deal: no deal suggestions trade scope and rights, never reveal the gap", () => {
  const check = core.checkTerms(brief, offer);
  const result = core.arbitrate({ buyerMax: 90000, sellerMin: SELLER_MIN });
  const paths = core.suggestPaths(brief, offer, check, result);
  assert.ok(paths.length >= 3);
  const text = JSON.stringify(paths);
  assert.ok(!text.includes("90000"));
  assert.ok(!text.includes(String(SELLER_MIN)));
  assert.ok(paths.some((path) => /usage/i.test(path.title)));
});

test("audit: hash chain verifies and tampering breaks it", () => {
  let log = [];
  log = core.appendAudit(log, { at: "2026-12-23T13:00:00.000Z", type: "brief", summary: "Brief read." });
  log = core.appendAudit(log, { at: "2026-12-23T13:01:00.000Z", type: "arbiter", summary: "Fair offer returned." });
  assert.equal(core.verifyAudit(log), true);
  assert.equal(log[1].prevHash, log[0].hash);
  const tampered = JSON.parse(JSON.stringify(log));
  tampered[0].summary = "Changed later.";
  assert.equal(core.verifyAudit(tampered), false);
});

test("deal sheet: identical terms keep one fingerprint across versions", () => {
  const result = core.arbitrate({ buyerMax: BUYER_MAX, sellerMin: SELLER_MIN });
  const first = core.buildDealSheet(brief, offer, result, 1).sheet;
  const second = core.buildDealSheet(brief, offer, result, 2).sheet;
  assert.equal(first.fingerprint, second.fingerprint);
  assert.equal(first.fingerprint.length, 16);
  assert.equal(core.verifyDealSheet(second), true);
});

test("trust: consent scope, expiry and revocation block restricted actions", () => {
  const c = core.createConsent(["negotiate"], "2027-01-11T17:00:00+01:00");
  assert.equal(core.canAct(c, "negotiate", "2026-12-23T12:00:00+01:00"), true);
  assert.equal(core.canAct(c, "sign", "2026-12-23T12:00:00+01:00"), false);
  assert.equal(core.canAct(c, "negotiate", "2027-02-01T12:00:00+01:00"), false);
  assert.equal(core.canAct(core.revokeConsent(c, "2026-12-23"), "negotiate"), false);
});

test("trust: evidence freshness never upgrades a sample link", () => {
  const f = core.evidenceFreshness({ ...offer.evidence[0], sourceType: "sample" }, "2026-12-23");
  assert.equal(f.label, "linked");
  assert.equal(f.index, 0);
  const real = core.evidenceFreshness({ ...offer.evidence[0], sourceType: "portfolio", url: "https://creator.work/portfolio" }, "2026-12-23");
  assert.equal(real.label, "verified");
  assert.equal(real.index, 100);
});

test("trust: counterfactuals trade value and leak no private limit", () => {
  const rows = core.counterfactuals(brief, 150000);
  assert.ok(rows.length >= 4);
  assert.ok(rows[1].illustrativePrice < 150000);
  assertNoPrivateLeak("counterfactuals", rows);
  assertNoPrivateLeak("explain", core.explainPrice(brief, offer, { outcome: "deal", offer: 150000 }));
  assertNoPrivateLeak("agent card", core.agentCard("creator"));
});

test("trust: replay and checks stay honest about conformance", () => {
  let log = core.appendAudit([], { type: "brief", summary: "Brief received" });
  log = core.appendAudit(log, { type: "deal", summary: "Fair offer found" });
  assert.equal(core.negotiationReplay(log).length, 2);
  assert.equal(core.negotiationReplay(log)[0].verifiedChain, true);
  const checks = core.trustChecks({ publicOutputClean: true, consentRevocable: true, evidenceHonest: true, dualApproval: true, auditVerified: true });
  assert.equal(checks.at(-1).pass, false);
});
