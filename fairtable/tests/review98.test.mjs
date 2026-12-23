import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const core = require("../core.js");
const mandateHandler = require("../api/mandate.js");

const brief = { title:"Five clips", deliverableCount:5, deliverable:"short clips", format:"Vertical 9:16",
  captions:true, deadlineDays:3, revisions:1, usageDays:30, usageType:"Paid social",
  exclusivityDays:14, sourceFilesRequired:true, feedbackDays:2, cancellationRequired:true };
const offer = { creatorName:"Sample creator", service:"Clips", deliverableCount:5, format:"Vertical 9:16",
  captions:true, deliveryDays:3, revisions:1, usageDays:30, usageType:"Paid social",
  exclusivityDays:14, sourceFilesIncluded:true, feedbackDays:2,
  cancellationTerms:"Cancel before work starts.", milestones:[{label:"Approval",percent:40},{label:"Delivery",percent:60}],
  evidence:[{claim:"Portfolio",label:"linked",url:"https://example.com/p",sourceType:"sample",ownership:"unverified"}] };
const NOW = "2026-12-23T12:00:00Z";

test("agent trace: six stages, timestamps, status, honest simulated and real labels", () => {
  const sample = core.judgeSample("deal", NOW);
  assert.deepEqual(sample.trace.map((s) => s.key),
    ["discovery","consent","evidence","terms","arbiter","approval"]);
  assert.deepEqual(sample.trace.map((s) => s.status),
    ["done","done","done","done","done","waiting"]);
  for (const step of sample.trace.slice(0, 5)) assert.equal(step.at, NOW);
  assert.match(sample.trace[0].mode, /Simulated/);
  assert.match(sample.trace[1].mode, /Simulated/);
  assert.match(sample.trace[3].mode, /Real/);
  assert.match(sample.trace[4].mode, /Local deterministic/);
  const server = core.buildAgentTrace({ audit: sample.audit, result: sample.result,
    checklist: sample.checklist, sheet: sample.sheet, sample: false, serverArbiter: true });
  assert.match(server[4].mode, /Real server run, sealed tokens only/);
  assert.match(server[0].mode, /consent required/);
  const empty = core.buildAgentTrace({});
  assert.ok(empty.every((s) => s.status === "waiting" && s.at === null));
  const missing = core.judgeSample("missing", NOW);
  assert.equal(missing.trace[3].status, "blocked");
  assert.equal(missing.trace[5].status, "waiting");
});

test("commitment proof: full salted SHA-256, match and mismatch, no raw mandate out", () => {
  const commitment = core.mandateCommitmentFull("brand", 180000, "private-salt-value");
  assert.match(commitment, /^[0-9a-f]{64}$/);
  assert.notEqual(commitment, core.mandateCommitmentFull("brand", 180000, "other-salt"));
  assert.notEqual(commitment, core.mandateCommitmentFull("creator", 180000, "private-salt-value"));
  const ok = core.verifyMandateCommitment("brand", 180000, "private-salt-value", commitment);
  assert.equal(ok.match, true);
  assert.equal(ok.recomputed, commitment);
  const bad = core.verifyMandateCommitment("brand", 185000, "private-salt-value", commitment);
  assert.equal(bad.match, false);
  assert.match(bad.detail, /Mismatch/);
  for (const out of [ok, bad]) {
    assert.ok(!JSON.stringify(out).includes("180000"));
    assert.ok(!JSON.stringify(out).includes("private-salt-value"));
  }
  assert.equal(core.verifyMandateCommitment("brand", 180000, "", commitment).match, false);
  assert.equal(core.mandateCommitmentFull("brand", -1, "salt"), null);
  /* Legacy truncated commitments still verify as a prefix, labelled truncated. */
  const legacy = core.verifyMandateCommitment("brand", 180000, "private-salt-value",
    core.mandateCommitment("brand", 180000, "private-salt-value"));
  assert.equal(legacy.match, true);
  assert.equal(legacy.truncated, true);
});

test("server mandate returns full commitment and owner only salt, never the figure", async () => {
  const req = { method:"POST", headers:{}, body:{ side:"brand", amount:180000 },
    socket:{ remoteAddress:"test-98-" + Math.random() } };
  const res = { statusCode:0, body:null, setHeader(){}, status(c){ this.statusCode=c; return this; },
    json(b){ this.body=b; return this; } };
  await mandateHandler(req, res);
  assert.equal(res.statusCode, 200);
  assert.match(res.body.commitment, /^[0-9a-f]{64}$/);
  assert.ok(res.body.salt);
  assert.equal(core.verifyMandateCommitment("brand", 180000, res.body.salt, res.body.commitment).match, true);
  assert.ok(!JSON.stringify(res.body).includes("180000"));
  assert.match(res.body.note, /Keep the salt private/);
});

test("judge flow steps: deal, no deal, missing, privacy, all without raw mandates", () => {
  const deal = core.judgeSample("deal", NOW);
  assert.equal(deal.result.outcome, "deal");
  assert.equal(deal.result.offer, 150000);
  assert.ok(deal.sheet.fingerprint);
  const noDeal = core.judgeSample("no-deal", NOW);
  assert.equal(noDeal.result.outcome, "no-deal");
  assert.equal(noDeal.sheet, null);
  const missing = core.judgeSample("missing", NOW);
  assert.equal(missing.result.outcome, "blocked");
  assert.ok(missing.checklist.blockers.length >= 2);
  assert.equal(deal.commitmentProof.correctEntry.match, true);
  assert.equal(deal.commitmentProof.alteredEntry.match, false);
  for (const sample of [deal, noDeal, missing]) {
    const text = JSON.stringify(sample);
    assert.ok(!text.includes("buyerMax") && !text.includes("sellerMin"));
    /* Milestone amounts on the public sheet can coincide with a sample
       figure, so check the rest of the output for the mandate figures. */
    const { sheet, ...rest } = sample;
    const restText = JSON.stringify(rest);
    assert.ok(!restText.includes("180000") && !restText.includes("120000"));
  }
  assert.ok(!JSON.stringify(noDeal).includes("90000"));
  const judgeHtml = readFileSync(new URL("../judge.html", import.meta.url), "utf8");
  for (const id of ["judge-step-1","judge-step-2","judge-step-3","step-1","step-2","step-3"]) {
    assert.ok(judgeHtml.includes('id="' + id + '"'), id);
  }
  assert.ok(judgeHtml.includes("not claimed"));
  const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.ok(indexHtml.includes('id="judge-flow"'));
  assert.ok(indexHtml.includes("judge.html#step-1"));
});

test("adversarial evidence: forged, duplicate, stale, mismatched and foreign refused or downgraded", () => {
  const assessed = core.assessAdversarialEvidence(core.adversarialEvidenceSample(NOW), NOW,
    { creatorName:"Sample creator" });
  assert.deepEqual(assessed.rows.map((r) => r.verdict),
    ["labelled","refused","refused","downgraded","refused","refused"]);
  assert.match(assessed.rows[1].reasons.join(" "), /Duplicate/);
  assert.match(assessed.rows[2].reasons.join(" "), /Forged or unsupported verified claim refused/);
  assert.match(assessed.rows[3].reasons.join(" "), /Stale verified evidence/);
  assert.match(assessed.rows[4].reasons.join(" "), /Mismatched source host/);
  assert.match(assessed.rows[5].reasons.join(" "), /different owner/);
  for (const row of assessed.rows) {
    if (row.verdict === "refused") assert.equal(row.label, "unproven");
  }
  const future = core.assessAdversarialEvidence([
    { claim:"Future check", label:"verified", url:"https://creator.example.org/work",
      sourceType:"portfolio", ownership:"verified", checkedAt:"2027-06-01" },
    { claim:"Plain http", label:"verified", url:"http://creator.example.org/work",
      sourceType:"portfolio", ownership:"verified", checkedAt:"2026-12-20" }
  ], NOW, { creatorName:"Sample creator" });
  assert.deepEqual(future.rows.map((r) => r.verdict), ["refused","refused"]);
  assert.match(future.rows[0].reasons.join(" "), /future/);
  assert.match(future.rows[1].reasons.join(" "), /Non HTTPS/);
});

test("probing attempts blocked with refusal reasons, term changes do not reset pair budget", () => {
  let state = core.createNegotiationState();
  for (let i = 0; i < 3; i += 1) {
    assert.equal(core.attemptBudgetCheck(state, brief, offer).allowed, true);
    state = core.runNegotiation(state, brief, offer, { buyerMax:180000, sellerMin:120000 }).state;
  }
  const refused = core.attemptBudgetCheck(state, brief, offer);
  assert.equal(refused.allowed, false);
  assert.match(refused.reason, /Refused\. Attempt limit reached for these exact terms/);
  const fourth = core.runNegotiation(state, brief, offer, { buyerMax:180000, sellerMin:120000 });
  assert.equal(fourth.result.outcome, "attempt-limit");
  assert.ok(!JSON.stringify(fourth).includes("180000"));
  /* Changing terms three more times exhausts the pair budget of 6. */
  for (const days of [31, 32, 33]) {
    state = core.runNegotiation(state, { ...brief, usageDays:days },
      { ...offer, usageDays:days }, { buyerMax:180000, sellerMin:120000 }).state;
  }
  const pairRefused = core.attemptBudgetCheck(state, { ...brief, usageDays:34 },
    { ...offer, usageDays:34 });
  assert.equal(pairRefused.allowed, false);
  assert.match(pairRefused.reason, /Total attempt limit reached for this pair/);
});

test("audit verify: every event checked, tamper demo on a copy, original untouched", () => {
  const sample = core.judgeSample("deal", NOW);
  const detailed = core.verifyAuditDetailed(sample.audit);
  assert.equal(detailed.ok, true);
  assert.equal(detailed.count, sample.audit.length);
  assert.ok(detailed.rows.every((r) => r.ok && r.checks.length === 7));
  assert.equal(core.verifyAuditDetailed([]).ok, false);
  const demo = core.tamperAuditCopy(sample.audit, 0);
  assert.equal(demo.verification.ok, false);
  assert.equal(demo.tamperedSeq, 1);
  assert.equal(demo.originalVerification.ok, true);
  assert.equal(core.verifyAudit(sample.audit), true);
  const reordered = JSON.parse(JSON.stringify(sample.audit));
  [reordered[0], reordered[1]] = [reordered[1], reordered[0]];
  assert.equal(core.verifyAuditDetailed(reordered).ok, false);
  const leaked = JSON.parse(JSON.stringify(sample.audit));
  leaked[0].detail = { buyerMax: 180000 };
  const leakedCheck = core.verifyAuditDetailed(leaked);
  assert.equal(leakedCheck.ok, false);
  assert.match(leakedCheck.rows[0].detail, /private mandate key/);
});

test("receipt verification: exported receipt passes, edited sheet, audit or commitments fail", () => {
  const sample = core.judgeSample("deal", NOW);
  const receipt = core.buildReceipt(sample.sheet, sample.audit, sample.commitments, NOW);
  const verified = core.verifyReceipt(receipt);
  assert.equal(verified.ok, true);
  assert.deepEqual(verified.checks.map((c) => c.name), [
    "Receipt hash","Issued time","Deal sheet fingerprint","Audit chain, every event",
    "Mandate commitments present","No private mandate keys"]);
  assert.ok(!JSON.stringify(receipt).includes("judge-sample-salt"));
  const badSheet = JSON.parse(JSON.stringify(receipt));
  badSheet.sheet.price = 1;
  assert.equal(core.verifyReceipt(badSheet).ok, false);
  const badAudit = JSON.parse(JSON.stringify(receipt));
  badAudit.audit[0].summary = "Changed after export";
  const badAuditCheck = core.verifyReceipt(badAudit);
  assert.equal(badAuditCheck.ok, false);
  assert.equal(badAuditCheck.checks.find((c) => c.name.startsWith("Audit chain")).ok, false);
  const noCommitments = JSON.parse(JSON.stringify(receipt));
  noCommitments.mandateCommitments = null;
  assert.equal(core.verifyReceipt(noCommitments).ok, false);
  assert.equal(core.verifyReceipt({ kind:"other" }).ok, false);
  assert.equal(core.verifyReceipt(null).ok, false);
});
