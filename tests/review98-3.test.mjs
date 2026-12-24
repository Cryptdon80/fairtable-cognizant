import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import crypto from "node:crypto";
const require = createRequire(import.meta.url);
const core = require("../core.js");
const clientVerify = require("../verify-manifest.js");
const manifestHandler = require("../api/audit-manifest.js");
const capabilityHandler = require("../api/capability.js");

let ipCounter = 0;
function mockRes() {
  return { statusCode: 0, body: null, setHeader() {},
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; } };
}
async function call(handler, body) {
  ipCounter += 1;
  const res = mockRes();
  await handler({ method: "POST", headers: {}, body,
    socket: { remoteAddress: "review3-" + ipCounter + "-" + Math.random() } }, res);
  return res;
}
function read(path) { return readFileSync(new URL("../" + path, import.meta.url), "utf8"); }
async function signedSample() {
  const sample = core.judgeSample("deal");
  const res = await call(manifestHandler, { action: "sign",
    sheet: sample.sheet, audit: sample.audit,
    commitments: sample.commitments });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.ok, true);
  return res.body;
}

test("client verify: signed manifest verifies with WebCrypto, no server", async () => {
  const envelope = await signedSample();
  const result = await clientVerify.verifySignedManifestClient(envelope,
    { pinnedFingerprint: envelope.publicKeyFingerprint });
  assert.equal(result.ok, true, JSON.stringify(result.checks.filter((c) => !c.ok)));
  assert.equal(result.status, "verified-in-browser");
  assert.equal(result.publicKeyFingerprint, envelope.publicKeyFingerprint);
  const unpinned = await clientVerify.verifySignedManifestClient(envelope);
  assert.equal(unpinned.ok, true);
  assert.match(unpinned.checks.find((c) => c.name === "Pinned fingerprint").detail,
    /integrity under the carried key only/);
});

test("client verify: tamper, wrong pin, swapped key and bad shapes fail closed", async () => {
  const envelope = await signedSample();
  const tampered = JSON.parse(JSON.stringify(envelope));
  tampered.manifest.auditCount += 1;
  assert.equal((await clientVerify.verifySignedManifestClient(tampered)).ok, false);
  const tamperedHead = JSON.parse(JSON.stringify(envelope));
  tamperedHead.manifest.auditHead = "0".repeat(16);
  assert.equal((await clientVerify.verifySignedManifestClient(tamperedHead)).ok, false);
  const wrongPin = await clientVerify.verifySignedManifestClient(envelope,
    { pinnedFingerprint: "0".repeat(64) });
  assert.equal(wrongPin.ok, false);
  assert.equal(wrongPin.checks.find((c) => c.name === "Pinned fingerprint").ok, false);
  assert.equal((await clientVerify.verifySignedManifestClient(envelope,
    { pinnedFingerprint: "not-a-fingerprint" })).ok, false);
  // Attacker re-signs the same manifest under their own key. Integrity
  // passes, the pinned fingerprint is what catches the substitution.
  const pair = crypto.generateKeyPairSync("ed25519");
  const forged = JSON.parse(JSON.stringify(envelope));
  forged.publicKey = pair.publicKey.export({ format: "pem", type: "spki" }).toString();
  forged.signature = crypto.sign(null,
    Buffer.from(core.signedManifestPayload(forged.manifest), "utf8"),
    pair.privateKey).toString("base64url");
  forged.publicKeyFingerprint = crypto.createHash("sha256")
    .update(pair.publicKey.export({ format: "der", type: "spki" })).digest("hex");
  // Fourth review: the envelope kid must match the fingerprint, so a
  // swapped key carrying the original kid now fails closed on its own.
  assert.equal((await clientVerify.verifySignedManifestClient(forged)).ok, false,
    "stale kid from the original signer fails closed");
  forged.kid = forged.publicKeyFingerprint;
  assert.equal((await clientVerify.verifySignedManifestClient(forged)).ok, true,
    "integrity under attacker key, which is why pinning matters");
  assert.equal((await clientVerify.verifySignedManifestClient(forged,
    { pinnedFingerprint: envelope.publicKeyFingerprint })).ok, false);
  // Stated fingerprint edited to hide the swap.
  const lying = JSON.parse(JSON.stringify(forged));
  lying.publicKeyFingerprint = envelope.publicKeyFingerprint;
  assert.equal((await clientVerify.verifySignedManifestClient(lying)).ok, false);
  for (const bad of [
    null, {}, { ...envelope, algorithm: "RS256" },
    { ...envelope, signature: "AAAA" },
    { ...envelope, publicKey: "-----BEGIN PUBLIC KEY-----\nAAAA\n-----END PUBLIC KEY-----" },
    { ...envelope, manifest: { ...envelope.manifest, buyerMax: 1 } }
  ]) {
    const result = await clientVerify.verifySignedManifestClient(bad);
    assert.equal(result.ok, false, JSON.stringify(bad).slice(0, 80));
  }
});

test("client verify: no WebCrypto Ed25519 means unsupported, never verified", async () => {
  const envelope = await signedSample();
  const noSubtle = await clientVerify.verifySignedManifestClient(envelope,
    { subtle: {} });
  assert.equal(noSubtle.ok, false);
  assert.equal(noSubtle.status, "unsupported");
  const refusing = { digest: crypto.subtle.digest.bind(crypto.subtle),
    importKey: async () => { throw new Error("Ed25519 unsupported"); },
    verify: async () => true };
  const refused = await clientVerify.verifySignedManifestClient(envelope,
    { subtle: refusing });
  assert.equal(refused.ok, false);
  assert.equal(refused.status, "unsupported");
});

test("corpus transparency: catalogue, coverage, reproduce, export verifies", () => {
  const report = core.runAdversarialCorpus({});
  assert.equal(report.totalCases, 432);
  assert.equal(report.totalFailed, 0);
  for (const row of report.invariants) {
    assert.ok(row.attackClass && row.generator && row.oracle && row.notCovered, row.key);
  }
  const catalogue = core.invariantCatalogue();
  assert.equal(catalogue.length, 12);
  assert.deepEqual(catalogue.map((row) => row.key).sort(),
    report.invariants.map((row) => row.key).sort());
  const transparency = core.corpusTransparencyReport(report);
  assert.equal(core.verifyCorpusTransparencyReport(transparency).ok, true);
  assert.equal(Object.values(transparency.coverageByAttackClass)
    .reduce((sum, n) => sum + n, 0), 432);
  assert.match(transparency.reproduce.browser, /20261223/);
  assert.equal(transparency.reproduce.node, "npm test");
  assert.ok(transparency.notCovered.length >= 4);
  assert.ok(!JSON.stringify(transparency).includes('"buyerMax"'));
  const edited = JSON.parse(JSON.stringify(transparency));
  edited.totalPassed += 1;
  assert.equal(core.verifyCorpusTransparencyReport(edited).ok, false);
  const editedSeed = JSON.parse(JSON.stringify(transparency));
  editedSeed.seed = 1;
  assert.equal(core.verifyCorpusTransparencyReport(editedSeed).ok, false);
  const invented = JSON.parse(JSON.stringify(transparency));
  invented.invariants[0].key = "invented-invariant";
  assert.equal(core.verifyCorpusTransparencyReport(invented).ok, false);
  // Determinism: same seed, same corpus hash, same report hash.
  const again = core.corpusTransparencyReport(core.runAdversarialCorpus({}));
  assert.equal(again.corpusHash, transparency.corpusHash);
  assert.equal(again.reportHash, transparency.reportHash);
});

test("race proofs: every interleaving counted, zero violations, naive kept", () => {
  const report = core.runRaceProofs();
  assert.equal(report.totalViolations, 0);
  assert.equal(report.totalInterleavings, 186);
  assert.deepEqual(Object.fromEntries(report.rows.map((r) => [r.key, r.interleavings])), {
    "single-use-consume": 24,
    "idempotency-claim": 24,
    "attempt-budget": 120,
    "approval-race": 6,
    "revoke-race": 12
  });
  assert.equal(report.naiveConsume.interleavings, 90);
  assert.ok(report.naiveConsume.violations > 0,
    "naive check then set must double spend somewhere, or the proof is theatre");
  assert.match(report.limits, /shared store/);
  assert.equal(core.runRaceProofs().proofHash, report.proofHash);
  assert.ok(!JSON.stringify(report).includes('"buyerMax"'));
});

test("token lifecycle: states, terminal rules, idempotent revoke", () => {
  const claims = core.capabilityClaims({ aud: "creator", sub: "sample-deal",
    scopes: ["view:brief"], iat: 1000, ttlSeconds: 3600,
    jti: "lifecycle-1", singleUse: true });
  const active = core.capabilityLifecycleState(claims, { nowSeconds: 1100 });
  assert.equal(active.state, "active");
  assert.equal(active.canConsume, true);
  assert.equal(active.canRevoke, true);
  assert.equal(active.secondsLeft, 3500);
  assert.equal(core.capabilityLifecycleState(claims,
    { nowSeconds: 4600 }).state, "expired");
  assert.equal(core.capabilityLifecycleState(claims,
    { nowSeconds: 500 }).state, "not-yet-active");
  assert.equal(core.capabilityLifecycleState(claims,
    { nowSeconds: 1100, revokedJtis: ["lifecycle-1"] }).state, "revoked");
  assert.equal(core.capabilityLifecycleState(claims,
    { nowSeconds: 1100, consumedJtis: ["lifecycle-1"] }).state, "consumed");
  assert.equal(core.capabilityLifecycleState(null, {}).state, "malformed");

  let record = core.createCapabilityLifecycle(claims, { nowSeconds: 1000 });
  let step = core.applyCapabilityLifecycleEvent(record, "verify",
    { nowSeconds: 1100 });
  assert.equal(step.ok, true);
  record = step.record;
  step = core.applyCapabilityLifecycleEvent(record, "revoke",
    { nowSeconds: 1200 });
  assert.equal(step.ok, true);
  assert.equal(step.state, "revoked");
  record = step.record;
  step = core.applyCapabilityLifecycleEvent(record, "revoke",
    { nowSeconds: 1300 });
  assert.equal(step.ok, true);
  assert.equal(step.duplicate, true);
  assert.equal(core.applyCapabilityLifecycleEvent(record, "verify",
    { nowSeconds: 1300 }).ok, false);
  assert.equal(core.applyCapabilityLifecycleEvent(record, "consume",
    { nowSeconds: 1300 }).ok, false);
  assert.equal(core.applyCapabilityLifecycleEvent(record, "attenuate",
    { nowSeconds: 1300 }).ok, false);

  const spent = core.createCapabilityLifecycle(claims, { nowSeconds: 1000 });
  const consumed = core.applyCapabilityLifecycleEvent(spent, "consume",
    { nowSeconds: 1100 });
  assert.equal(consumed.state, "consumed");
  assert.equal(core.applyCapabilityLifecycleEvent(consumed.record, "consume",
    { nowSeconds: 1200 }).ok, false);
  const revokedAfterSpend = core.applyCapabilityLifecycleEvent(
    consumed.record, "revoke", { nowSeconds: 1200 });
  assert.equal(revokedAfterSpend.ok, true);
  assert.equal(revokedAfterSpend.state, "revoked");

  const reusable = core.capabilityClaims({ aud: "creator", sub: "sample-deal",
    scopes: ["view:brief"], iat: 1000, ttlSeconds: 3600,
    jti: "lifecycle-2", singleUse: false });
  const reusableRecord = core.createCapabilityLifecycle(reusable,
    { nowSeconds: 1000 });
  const noConsume = core.applyCapabilityLifecycleEvent(reusableRecord,
    "consume", { nowSeconds: 1100 });
  assert.equal(noConsume.ok, false);
  assert.match(noConsume.reason, /not single use/);
  assert.equal(core.applyCapabilityLifecycleEvent(reusableRecord, "revoke",
    { nowSeconds: 4700 }).ok, false, "expired grant has nothing to revoke");
});

test("token lifecycle: paste parsing, unverified claims, query refused", async () => {
  const minted = await call(capabilityHandler, { action: "mint",
    audience: "creator", subject: "sample-deal", scopes: ["view:brief"],
    ttlSeconds: 900, singleUse: true });
  assert.equal(minted.body.ok, true);
  const token = minted.body.token;
  for (const input of [token,
    "https://example.com/invariants.html#cap=" + encodeURIComponent(token),
    "invariants.html#cap=" + encodeURIComponent(token)]) {
    const parsed = core.parseCapabilityTokenInput(input);
    assert.equal(parsed.ok, true);
    assert.equal(parsed.token, token);
    assert.equal(parsed.claims.jti, minted.body.claims.jti);
    assert.equal(parsed.claimsVerified, false,
      "payload claims stay unverified until the server MAC check");
  }
  assert.equal(core.parseCapabilityTokenInput(
    "invariants.html?cap=" + encodeURIComponent(token)).ok, false);
  assert.equal(core.parseCapabilityTokenInput("").ok, false);
  assert.equal(core.parseCapabilityTokenInput("hello").ok, false);
  const garbage = core.parseCapabilityTokenInput("ftcap1.AAAA.BBBB");
  assert.equal(garbage.ok, true);
  assert.equal(garbage.claims, null);
  // Full server lifecycle: verify, revoke, verify fails, revoke again ok.
  const verify = () => call(capabilityHandler, { action: "verify", token,
    audience: "creator", subject: "sample-deal", requiredScope: "view:brief" });
  assert.equal((await verify()).body.ok, true);
  assert.equal((await call(capabilityHandler,
    { action: "revoke", token })).body.ok, true);
  const after = await verify();
  assert.equal(after.body.ok, false);
  assert.match(after.body.reasons.join(" "), /revoked/);
  assert.equal((await call(capabilityHandler,
    { action: "revoke", token })).body.ok, true);
});

test("pages: client verify, transparency, race and lifecycle UI wired", () => {
  const audit = read("audit.html");
  const invariants = read("invariants.html");
  const app = read("app.js");
  const invariantsJs = read("invariants.js");
  const verifyJs = read("verify-manifest.js");
  for (const id of ["manifest-pin", "verify-manifest-paste",
    "verify-manifest-server", "tamper-manifest"]) {
    assert.ok(audit.includes('id="' + id + '"'), id);
  }
  assert.ok(audit.includes('<script src="verify-manifest.js?v=reviewfix1224"></script>'));
  assert.ok(audit.indexOf("verify-manifest.js") < audit.indexOf("app.js"),
    "verifier loads before app wiring");
  assert.match(audit, /verifies the signature in your browser with WebCrypto/);
  assert.match(app, /verifySignedManifestClient/);
  assert.match(verifyJs, /fail closed/i);
  for (const id of ["export-corpus", "copy-corpus-hash",
    "corpus-transparency", "race-proofs", "run-races", "export-races",
    "race-output", "token-lifecycle", "cap-state", "cap-countdown",
    "cap-paste", "cap-load", "cap-revoke-verify", "cap-clear",
    "cap-lifecycle-log"]) {
    assert.ok(invariants.includes('id="' + id + '"'), id);
  }
  assert.match(invariantsJs, /corpusTransparencyReport/);
  assert.match(invariantsJs, /runRaceProofs/);
  assert.match(invariantsJs, /applyCapabilityLifecycleEvent/);
  assert.match(invariantsJs, /parseCapabilityTokenInput/);
  assert.ok(!invariantsJs.includes("localStorage"),
    "tokens never stored");
  for (const text of [audit, invariants, app, invariantsJs, verifyJs,
    read("core.js"), read("styles.css")]) {
    assert.ok(!text.includes("\u2014"), "no em dash");
  }
});
