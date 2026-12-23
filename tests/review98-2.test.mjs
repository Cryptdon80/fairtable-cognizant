import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import crypto from "node:crypto";
const require = createRequire(import.meta.url);
const core = require("../core.js");
const capabilityHandler = require("../api/capability.js");
const manifestHandler = require("../api/audit-manifest.js");
const negotiateHandler = require("../api/negotiate.js");
const { seal } = require("../api/_seal.js");

const brief = { title:"Five clips", deliverableCount:5, deliverable:"short clips", format:"Vertical 9:16",
  captions:true, deadlineDays:3, revisions:1, usageDays:30, usageType:"Paid social",
  exclusivityDays:14, sourceFilesRequired:true, feedbackDays:2, cancellationRequired:true };
const offer = { creatorName:"Sample creator", service:"Clips", deliverableCount:5, format:"Vertical 9:16",
  captions:true, deliveryDays:3, revisions:1, usageDays:30, usageType:"Paid social",
  exclusivityDays:14, sourceFilesIncluded:true, feedbackDays:2,
  cancellationTerms:"Cancel before work starts.", milestones:[{label:"Approval",percent:40},{label:"Delivery",percent:60}],
  evidence:[{claim:"Portfolio",label:"linked",url:"https://example.com/p",sourceType:"sample",ownership:"unverified"}] };
const NOW = "2026-12-23T12:00:00Z";
let ipCounter = 0;
function mockRes() {
  return { statusCode:0, body:null, setHeader(){},
    status(code){ this.statusCode = code; return this; },
    json(body){ this.body = body; return this; } };
}
async function call(handler, body, headers = {}) {
  ipCounter += 1;
  const req = { method:"POST", headers, body,
    socket:{ remoteAddress:"review2-" + ipCounter + "-" + Math.random() } };
  const res = mockRes();
  await handler(req, res);
  return res;
}
function read(path) { return readFileSync(new URL("../" + path, import.meta.url), "utf8"); }

test("capability model: scoped claims validate, child only narrows, fragment only", () => {
  const parent = core.capabilityClaims({ aud:"creator", sub:"sample-deal",
    scopes:["view:brief","share:trace"], iat:1000, ttlSeconds:3600,
    jti:"parent-cap-1", singleUse:false });
  assert.ok(parent);
  assert.equal(core.validateCapabilityClaims(parent,
    { nowSeconds:1100, audience:"creator", subject:"sample-deal",
      requiredScope:"view:brief" }).ok, true);
  for (const options of [
    { nowSeconds:4600 },
    { nowSeconds:1100, audience:"brand" },
    { nowSeconds:1100, subject:"other-deal" },
    { nowSeconds:1100, requiredScope:"approve:sheet" },
    { nowSeconds:1100, revokedJtis:["parent-cap-1"] }
  ]) assert.equal(core.validateCapabilityClaims(parent, options).ok, false);
  const child = core.attenuateCapability(parent,
    { scopes:["view:brief"], exp:parent.exp - 60, singleUse:true, jti:"child-cap-1" });
  assert.equal(child.ok, true);
  assert.equal(child.claims.parent, "parent-cap-1");
  assert.equal(core.validateCapabilityClaims(child.claims,
    { nowSeconds:1100, consumedJtis:["child-cap-1"] }).ok, false);
  for (const widening of [
    { scopes:["view:brief","approve:sheet"], jti:"child-cap-2" },
    { scopes:["view:brief"], exp:parent.exp + 1, jti:"child-cap-3" },
    { scopes:["view:brief"], aud:"brand", jti:"child-cap-4" },
    { scopes:["view:brief"], sub:"other-deal", jti:"child-cap-5" },
    { scopes:["view:brief"], jti:"parent-cap-1" }
  ]) assert.equal(core.attenuateCapability(parent, widening).ok, false);
  const single = core.capabilityClaims({ aud:"creator", sub:"sample-deal",
    scopes:["view:brief"], iat:1000, ttlSeconds:600, jti:"single-cap-1",
    singleUse:true });
  assert.equal(core.attenuateCapability(single,
    { scopes:["view:brief"], singleUse:false, jti:"single-cap-2" }).ok, false);
  assert.equal(core.capabilityClaims({ aud:"creator", sub:"sample-deal",
    scopes:["admin"], iat:1000, ttlSeconds:600, jti:"bad-scope-1" }), null);
  const url = core.capabilityUrl("invariants.html", "ftcap1.abcDEF123_-xyz.abcDEF123_-xyz");
  assert.match(url, /^invariants\.html#cap=/);
  assert.equal(core.parseCapabilityUrl(url).ok, true);
  assert.equal(core.parseCapabilityUrl(
    "invariants.html?cap=ftcap1.abcDEF123_-xyz.abcDEF123_-xyz").ok, false);
  assert.equal(core.capabilityUrl("javascript:alert(1)",
    "ftcap1.abcDEF123_-xyz.abcDEF123_-xyz"), null);
});

test("capability API: demo issuer fences, attenuation, tamper, revoke", async () => {
  const approve = await call(capabilityHandler, { action:"mint", audience:"creator",
    subject:"sample-deal", scopes:["approve:sheet"] });
  assert.equal(approve.statusCode, 403);
  const other = await call(capabilityHandler, { action:"mint", audience:"creator",
    subject:"real-deal", scopes:["view:brief"] });
  assert.equal(other.statusCode, 403);
  const minted = await call(capabilityHandler, { action:"mint", audience:"creator",
    subject:"sample-deal", scopes:["view:brief","share:trace"], singleUse:true });
  assert.equal(minted.statusCode, 200);
  assert.match(minted.body.url, /^invariants\.html#cap=ftcap1\./);
  assert.ok(!JSON.stringify(minted.body).includes("180000"));
  const verified = await call(capabilityHandler, { action:"verify",
    token:minted.body.token, audience:"creator", subject:"sample-deal",
    requiredScope:"share:trace" });
  assert.equal(verified.body.ok, true);
  const wrongScope = await call(capabilityHandler, { action:"verify",
    token:minted.body.token, requiredScope:"approve:sheet" });
  assert.equal(wrongScope.statusCode, 403);
  const widened = await call(capabilityHandler, { action:"attenuate",
    token:minted.body.token, scopes:["view:brief","approve:sheet"] });
  assert.equal(widened.statusCode, 403);
  const child = await call(capabilityHandler, { action:"attenuate",
    token:minted.body.token, scopes:["view:brief"] });
  assert.equal(child.statusCode, 200);
  assert.deepEqual(child.body.claims.scopes, ["view:brief"]);
  assert.equal(child.body.claims.singleUse, true, "child keeps single use");
  const tampered = minted.body.token.slice(0, -2) +
    (minted.body.token.endsWith("aa") ? "bb" : "aa");
  const bad = await call(capabilityHandler, { action:"verify", token:tampered });
  assert.equal(bad.statusCode, 403);
  const revoked = await call(capabilityHandler, { action:"revoke", token:child.body.token });
  assert.equal(revoked.body.ok, true);
  const afterRevoke = await call(capabilityHandler, { action:"verify", token:child.body.token });
  assert.equal(afterRevoke.statusCode, 403);
  assert.match(afterRevoke.body.reasons.join(" "), /revoked/);
});

test("concurrency: parallel single use consume succeeds exactly once", async () => {
  const minted = await call(capabilityHandler, { action:"mint", audience:"creator",
    subject:"sample-deal", scopes:["view:brief"], singleUse:true });
  const results = await Promise.all(Array.from({ length:12 }, () =>
    call(capabilityHandler, { action:"consume", token:minted.body.token,
      audience:"creator", subject:"sample-deal", requiredScope:"view:brief" })));
  assert.equal(results.filter((r) => r.statusCode === 200).length, 1);
  assert.equal(results.filter((r) => r.statusCode === 403).length, 11);
  const again = await call(capabilityHandler, { action:"verify", token:minted.body.token });
  assert.equal(again.statusCode, 403);
});

test("adversarial corpus: seeded, deterministic, twelve invariants, no private output", () => {
  const first = core.runAdversarialCorpus({ seed:20261223, casesPerInvariant:36, nowIso:NOW });
  const second = core.runAdversarialCorpus({ seed:20261223, casesPerInvariant:36, nowIso:NOW });
  assert.deepEqual(first, second);
  assert.equal(first.totalCases, 432);
  assert.equal(first.totalPassed, 432);
  assert.equal(first.totalFailed, 0);
  assert.deepEqual(first.failures, []);
  assert.equal(first.invariants.length, 12);
  assert.match(first.corpusHash, /^[0-9a-f]{64}$/);
  const otherSeed = core.runAdversarialCorpus({ seed:7, casesPerInvariant:36, nowIso:NOW });
  assert.notEqual(otherSeed.corpusHash, first.corpusHash);
  assert.equal(otherSeed.totalFailed, 0);
  const small = core.runAdversarialCorpus({ seed:20261223, casesPerInvariant:2, nowIso:NOW });
  assert.equal(small.totalCases, 24);
  assert.equal(small.totalPassed, 24);
  const text = JSON.stringify(first);
  for (const leak of ["buyerMax", "sellerMin", "180000", "120000", "corpus-salt"]) {
    assert.ok(!text.includes(leak), leak);
  }
  assert.match(first.note, /not a proof/);
  const page = read("invariants.html");
  const js = read("invariants.js");
  for (const id of ["corpus", "run-corpus", "corpus-output", "capability",
      "cap-mint", "cap-attenuate", "cap-verify", "cap-consume", "cap-revoke"]) {
    assert.ok(page.includes('id="' + id + '"'), id);
  }
  assert.ok(js.includes("runAdversarialCorpus"));
  assert.ok(page.includes("not a proof about every input"));
  assert.ok(page.includes("never grants approve:sheet"));
});

test("signed audit manifest: core binding, Ed25519 sign and verify, tamper fails", async () => {
  const sample = core.judgeSample("deal", NOW);
  const manifest = core.buildAuditManifest({ sheet:sample.sheet, audit:sample.audit,
    commitments:sample.commitments, issuedAt:NOW });
  assert.equal(core.verifyAuditManifest(manifest,
    { sheet:sample.sheet, audit:sample.audit, commitments:sample.commitments,
      nowIso:NOW }).ok, true);
  assert.equal(manifest.auditCount, sample.audit.length);
  assert.equal(manifest.sheetFingerprint, sample.sheet.fingerprint);
  for (const edit of [
    (m) => { m.auditHead = "0000000000000000"; },
    (m) => { m.auditCount += 1; },
    (m) => { m.sheetFingerprint = "0000000000000000"; },
    (m) => { m.commitments.brand = "0".repeat(64); }
  ]) {
    const copy = JSON.parse(JSON.stringify(manifest));
    edit(copy);
    assert.equal(core.verifyAuditManifest(copy,
      { sheet:sample.sheet, audit:sample.audit,
        commitments:sample.commitments, nowIso:NOW }).ok, false);
  }
  const signed = await call(manifestHandler, { action:"sign", sheet:sample.sheet,
    audit:sample.audit, commitments:sample.commitments });
  assert.equal(signed.statusCode, 200);
  assert.equal(signed.body.algorithm, "Ed25519");
  assert.match(signed.body.publicKeyFingerprint, /^[0-9a-f]{64}$/);
  assert.ok(["ephemeral-prototype", "configured-key"].includes(signed.body.keySource));
  assert.ok(!JSON.stringify(signed.body).includes("PRIVATE KEY"));
  assert.ok(!JSON.stringify(signed.body).includes("buyerMax"));
  const verified = await call(manifestHandler,
    { action:"verify", envelope:signed.body });
  assert.equal(verified.body.ok, true);
  const tamperedManifest = JSON.parse(JSON.stringify(signed.body));
  tamperedManifest.manifest.auditCount += 1;
  const badManifest = await call(manifestHandler,
    { action:"verify", envelope:tamperedManifest });
  assert.equal(badManifest.body.ok, false);
  const tamperedSignature = JSON.parse(JSON.stringify(signed.body));
  tamperedSignature.signature =
    (tamperedSignature.signature[0] === "A" ? "B" : "A") +
    tamperedSignature.signature.slice(1);
  const badSignature = await call(manifestHandler,
    { action:"verify", envelope:tamperedSignature });
  assert.equal(badSignature.body.ok, false);
  const wrongFingerprint = JSON.parse(JSON.stringify(signed.body));
  wrongFingerprint.publicKeyFingerprint = "0".repeat(64);
  const badFingerprint = await call(manifestHandler,
    { action:"verify", envelope:wrongFingerprint });
  assert.equal(badFingerprint.body.ok, false);
  const auditPage = read("audit.html");
  assert.ok(auditPage.includes('id="signed-manifest"'));
  assert.ok(auditPage.includes("pinned through a channel you already trust"));
});

test("signed audit manifest: configured key fingerprint is stable", async () => {
  const pair = crypto.generateKeyPairSync("ed25519");
  const previous = process.env.FAIRTABLE_AUDIT_PRIVATE_KEY;
  process.env.FAIRTABLE_AUDIT_PRIVATE_KEY =
    pair.privateKey.export({ format:"pem", type:"pkcs8" }).toString();
  try {
    const sample = core.judgeSample("deal", NOW);
    const one = await call(manifestHandler, { action:"sign", sheet:sample.sheet,
      audit:sample.audit, commitments:sample.commitments });
    const two = await call(manifestHandler, { action:"sign", sheet:sample.sheet,
      audit:sample.audit, commitments:sample.commitments });
    assert.equal(one.body.keySource, "configured-key");
    assert.equal(one.body.publicKeyFingerprint, two.body.publicKeyFingerprint);
    const verified = await call(manifestHandler, { action:"verify", envelope:one.body });
    assert.equal(verified.body.ok, true);
  } finally {
    if (previous === undefined) delete process.env.FAIRTABLE_AUDIT_PRIVATE_KEY;
    else process.env.FAIRTABLE_AUDIT_PRIVATE_KEY = previous;
  }
});

test("trace deep link: build, parse, highlight wiring, hostile links refused", () => {
  assert.equal(core.traceDeepLink("judge.html", "arbiter"),
    "judge.html#step-1-trace-arbiter");
  assert.equal(core.traceDeepLink("judge.html", "terms", { judgeStep:2 }),
    "judge.html#step-2-trace-terms");
  assert.equal(core.traceDeepLink("arbiter.html", "approval"),
    "arbiter.html#trace-approval");
  assert.equal(core.traceDeepLink("judge.html", "admin"), null);
  assert.equal(core.traceDeepLink("index.html", "arbiter"), null);
  assert.deepEqual(core.parseTraceDeepLink("judge.html#step-1-trace-arbiter"),
    { page:"judge.html", step:"arbiter", judgeStep:1,
      anchor:"step-1-trace-arbiter", href:"judge.html#step-1-trace-arbiter" });
  assert.equal(core.parseTraceDeepLink("arbiter.html?trace=evidence").step, "evidence");
  assert.equal(core.parseTraceDeepLink("#trace-consent").page, "arbiter.html");
  for (const hostile of [
    "judge.html#step-1-trace-admin",
    "arbiter.html?trace=admin",
    "judge.html?buyerMax=180000#step-1-trace-arbiter",
    "arbiter.html#step-1-trace-arbiter",
    "javascript:alert(1)"
  ]) assert.equal(core.parseTraceDeepLink(hostile), null, hostile);
  const judgeJs = read("judge.js");
  const appJs = read("app.js");
  assert.ok(judgeJs.includes("step-' +\n        stepNumber + '-trace-'") ||
    judgeJs.includes("trace-' + esc(step.key)"));
  assert.ok(judgeJs.includes("applyTraceDeepLink"));
  assert.ok(judgeJs.includes("parseTraceDeepLink"));
  assert.ok(appJs.includes('id="trace-\''));
  assert.ok(appJs.includes("Link to this step"));
  assert.ok(read("invariants.html").includes("judge.html#step-1-trace-arbiter"));
  assert.ok(read("index.html").includes("judge.html#step-1-trace-arbiter"));
});

test("concurrency: parallel attempt reservations cannot overspend the probing budget", async () => {
  const ledger = core.createAttemptLedger();
  const reservations = await Promise.all(Array.from({ length:24 }, async (_, i) => {
    await new Promise((resolve) => setTimeout(resolve, i % 3));
    const changedBrief = { ...brief };
    const changedOffer = { ...offer };
    if (i >= 8) {
      changedBrief.usageDays = 30 + i;
      changedOffer.usageDays = 30 + i;
    }
    return core.reserveNegotiationAttempt(ledger, changedBrief, changedOffer);
  }));
  assert.equal(reservations.filter((r) => r.allowed).length, 6);
  assert.equal(ledger.totalAttempts, 6);
  for (const count of Object.values(ledger.attempts)) {
    assert.ok(count <= core.MAX_ATTEMPTS_PER_TERMS);
  }
  const blockedLedger = core.createAttemptLedger();
  const blocked = core.reserveNegotiationAttempt(blockedLedger, brief,
    { ...offer, usageDays:null, usageType:"" });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.blocked, true);
  assert.equal(blockedLedger.totalAttempts, 0);
});

test("idempotency ledger: claim, in flight, replay, conflict, expiry, release", () => {
  const ledger = core.createIdempotencyLedger();
  const hash = core.requestFingerprint({ offer:"same" });
  const otherHash = core.requestFingerprint({ offer:"different" });
  assert.equal(core.claimIdempotency(ledger, "key-12345678", hash, 1000).status, "claimed");
  assert.equal(core.claimIdempotency(ledger, "key-12345678", hash, 1001).status, "in-flight");
  assert.equal(core.claimIdempotency(ledger, "key-12345678", otherHash, 1001).status, "conflict");
  assert.equal(core.completeIdempotency(ledger, "key-12345678",
    { ok:true, buyerMax:180000, result:{ outcome:"deal" } }), true);
  const replay = core.claimIdempotency(ledger, "key-12345678", hash, 1002);
  assert.equal(replay.status, "replay");
  assert.equal(replay.response.result.outcome, "deal");
  assert.ok(!JSON.stringify(replay.response).includes("buyerMax"));
  assert.equal(core.claimIdempotency(ledger, "short", hash, 1000).status, "invalid");
  const expiring = core.createIdempotencyLedger();
  assert.equal(core.claimIdempotency(expiring, "key-expiring", hash, 1000, 10).status, "claimed");
  assert.equal(core.releaseIdempotency(expiring, "key-expiring"), true);
  assert.equal(core.claimIdempotency(expiring, "key-expiring", otherHash, 1001, 10).status, "claimed");
  assert.equal(core.claimIdempotency(expiring, "key-expiring", hash, 2000).status, "claimed",
    "expired entry can be claimed again");
});

test("concurrency: parallel negotiate retries replay one attempt, conflict on change", async () => {
  const body = { brandToken:seal("brand", 180000), creatorToken:seal("creator", 120000),
    brief, offer, negotiation:core.createNegotiationState() };
  const key = "negotiate-" + Math.random().toString(36).slice(2, 12);
  const results = await Promise.all(Array.from({ length:10 }, () =>
    call(negotiateHandler, body, { "idempotency-key":key })));
  assert.ok(results.every((r) => r.statusCode === 200 && r.body.ok));
  assert.ok(results.every((r) => r.body.attemptsUsed === 1));
  assert.ok(results.every((r) => r.body.result.offer === results[0].body.result.offer));
  assert.equal(results.filter((r) => r.body.idempotentReplay === false).length, 1);
  assert.equal(results.filter((r) => r.body.idempotentReplay === true).length, 9);
  const replay = await call(negotiateHandler, body, { "idempotency-key":key });
  assert.equal(replay.body.idempotentReplay, true);
  assert.equal(replay.body.attemptsUsed, 1);
  const conflict = await call(negotiateHandler,
    { ...body, offer:{ ...offer, usageDays:31 } }, { "idempotency-key":key });
  assert.equal(conflict.statusCode, 409);
  const noKey = await call(negotiateHandler, body);
  assert.equal(noKey.statusCode, 200);
  assert.equal(noKey.body.attemptsUsed, 1);
  for (const result of [...results, replay, noKey]) {
    assert.ok(!JSON.stringify(result.body).includes("180000"));
    assert.ok(!JSON.stringify(result.body).includes("120000"));
  }
});

test("approval idempotency: replay no op, opposite decision conflicts", () => {
  const built = core.buildDealSheet(brief, offer,
    { outcome:"deal", offer:150000, currency:"NGN" }, 1);
  const one = core.decideDealSheetIdempotent(built.sheet, "approved", "brand");
  assert.equal(one.ok, true);
  assert.equal(one.duplicate, false);
  assert.equal(one.sheet.status, "pending-approval");
  const replay = core.decideDealSheetIdempotent(one.sheet, "approved", "brand");
  assert.equal(replay.ok, true);
  assert.equal(replay.duplicate, true);
  assert.deepEqual(replay.sheet, one.sheet);
  const conflict = core.decideDealSheetIdempotent(one.sheet, "rejected", "brand");
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
  const both = core.decideDealSheetIdempotent(one.sheet, "approved", "creator");
  assert.equal(both.sheet.status, "approved");
  const replayAfterClose = core.decideDealSheetIdempotent(both.sheet, "approved", "creator");
  assert.equal(replayAfterClose.ok, true);
  assert.equal(replayAfterClose.duplicate, true);
  const appJs = read("app.js");
  assert.ok(appJs.includes("decideDealSheetIdempotent"));
  assert.ok(appJs.includes("Idempotency-Key"));
  assert.ok(appJs.includes("runInFlight"));
});

test("pages: invariants in every menu, no em dash, menu stays ink not green", () => {
  const pages = ["index.html","brief.html","offer.html","checks.html","arbiter.html",
    "deal-sheet.html","audit.html","trust.html","conformance.html","judge.html",
    "invariants.html"];
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.includes('href="invariants.html"'), page);
    assert.ok(!html.includes("\u2014"), page + " em dash");
  }
  const styles = read("styles.css");
  assert.ok(styles.includes(".menu-panel{position:fixed;inset:0;z-index:49;background:var(--ink)"));
  assert.ok(styles.includes(".corpus-summary"));
  const newCss = styles.slice(styles.indexOf("Second Arena review fixes"));
  assert.ok(!/green|#57d977|#17663a/i.test(newCss), "new css adds no green");
  for (const file of ["core.js","app.js","judge.js","invariants.js",
      "api/capability.js","api/audit-manifest.js","api/negotiate.js"]) {
    assert.ok(!read(file).includes("\u2014"), file + " em dash");
  }
});
