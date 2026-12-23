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
  usageType: "Paid social"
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
  milestones: [
    { label: "On approval", percent: 40 },
    { label: "On delivery", percent: 60 }
  ],
  evidence: [
    { claim: "Portfolio of product clips", label: "verified", url: "https://example.com/portfolio" },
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

  const approved = core.decideDealSheet(built.sheet, "approved", "brand");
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
});
