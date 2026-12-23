import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { execFileSync, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import crypto from "node:crypto";
const require = createRequire(import.meta.url);
const core = require("../core.js");
const manifestHandler = require("../api/audit-manifest.js");
const publicKeyHandler = require("../api/public-key.js");
const verifier = await import("../verifier/verify.mjs");

let ipCounter = 0;
function mockRes() {
  return { statusCode: 0, body: null, headers: {},
    setHeader(name, value) { this.headers[name] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; } };
}
async function call(handler, req) {
  ipCounter += 1;
  const res = mockRes();
  await handler({ method: "GET", headers: {}, url: "/api/public-key",
    socket: { remoteAddress: "review4-" + ipCounter }, ...req }, res);
  return res;
}
function read(path) {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}
function approvedSample() {
  const sample = core.judgeSample("deal");
  const sheet = core.decideDealSheet(
    core.decideDealSheet(sample.sheet, "approved", "brand").sheet,
    "approved", "creator").sheet;
  const audit = core.appendAudit(sample.audit, {
    at: new Date().toISOString(), type: "approval",
    summary: "Sample brand and creator approved " + sheet.fingerprint + "." });
  return { sample, sheet, audit };
}
async function signedBundle() {
  const { sample, sheet, audit } = approvedSample();
  const receipt = core.buildReceipt(sheet, audit, sample.commitments,
    new Date().toISOString());
  const signRes = await call(manifestHandler, { method: "POST",
    url: "/api/audit-manifest",
    body: { action: "sign", sheet, audit, commitments: sample.commitments } });
  assert.equal(signRes.statusCode, 200);
  const keyRes = await call(publicKeyHandler, {});
  assert.equal(keyRes.statusCode, 200);
  const prepared = core.buildPaymentAttestation({ sheet,
    rail: "bank-transfer", preparedAt: new Date().toISOString() });
  assert.equal(prepared.ok, true);
  const bundle = core.buildVerificationBundle({ receipt,
    signedManifest: signRes.body, paymentAttestation: prepared.attestation,
    publicKey: keyRes.body });
  return { bundle, sheet, signRes, keyRes, prepared };
}
function rehashBundle(bundle) {
  const copy = { ...bundle };
  delete copy.bundleHash;
  bundle.bundleHash = core.sha256Hex(core.canonicalJson(copy));
  return bundle;
}

test("independent verifier: zero dependency, no FairTable import, self test passes", () => {
  const source = read("verifier/verify.mjs");
  const imports = [...source.matchAll(/^import .* from "([^"]+)";$/gm)]
    .map((match) => match[1]);
  assert.deepEqual(imports.sort(),
    ["node:crypto", "node:fs", "node:path", "node:url"]);
  assert.ok(!source.includes("require("), "no CommonJS require");
  assert.ok(!/from "\.\.?\//.test(source), "no relative import");
  const pkg = JSON.parse(read("package.json"));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
  const result = verifier.runSelfTest();
  assert.equal(result.ok, true, JSON.stringify(result.cases));
  const cli = execFileSync(process.execPath,
    ["verifier/verify.mjs", "--self-test"],
    { cwd: new URL("..", import.meta.url), encoding: "utf8" });
  assert.match(cli, /VERIFIED/);
  assert.match(cli, /prepared, not settled/);
  assert.match(cli, /No official conformance is claimed/);
});

test("independent verifier: real signed bundle passes offline, tamper and wrong pin fail", async () => {
  const { bundle, keyRes } = await signedBundle();
  const pin = keyRes.body.publicKeyFingerprint;
  const good = verifier.verifyDocument(bundle, { pin });
  assert.equal(good.ok, true,
    JSON.stringify(good.checks.filter((check) => !check.ok)));
  assert.ok(good.checks.some((check) =>
    check.name === "Ed25519 signature" && check.ok));
  assert.ok(good.checks.some((check) =>
    check.name === "JWKS matches signed manifest key" && check.ok));
  assert.ok(good.checks.some((check) =>
    check.name === "Prepared, not settled" && check.ok));
  const unpinned = verifier.verifyDocument(bundle);
  assert.equal(unpinned.ok, true);
  assert.ok(unpinned.checks.some((check) => check.warn &&
    /not signer identity/.test(check.detail)));
  assert.equal(verifier.verifyDocument(bundle,
    { pin: "0".repeat(64) }).ok, false);

  const tamperedSheet = rehashBundle(JSON.parse(JSON.stringify(bundle)));
  tamperedSheet.receipt.sheet.price += 1;
  rehashBundle(tamperedSheet);
  assert.equal(verifier.verifyDocument(tamperedSheet, { pin }).ok, false);
  const tamperedManifest = JSON.parse(JSON.stringify(bundle));
  tamperedManifest.signedManifest.manifest.auditCount += 1;
  rehashBundle(tamperedManifest);
  assert.equal(verifier.verifyDocument(tamperedManifest, { pin }).ok, false);
  const settled = JSON.parse(JSON.stringify(bundle));
  settled.paymentAttestation.status = "settled";
  settled.paymentAttestation.settlementClaimed = true;
  const attestationCopy = { ...settled.paymentAttestation };
  delete attestationCopy.attestationHash;
  settled.paymentAttestation.attestationHash =
    core.sha256Hex(core.canonicalJson(attestationCopy));
  rehashBundle(settled);
  const settledResult = verifier.verifyDocument(settled, { pin });
  assert.equal(settledResult.ok, false);
  assert.equal(settledResult.checks.find((check) =>
    check.name === "Prepared, not settled").ok, false,
    "settled claim fails on its own check, not only on hashes");

  const dir = mkdtempSync(join(tmpdir(), "fairtable-verify-"));
  const file = join(dir, "bundle.json");
  writeFileSync(file, JSON.stringify(bundle));
  const pass = spawnSync(process.execPath,
    ["verifier/verify.mjs", file, "--pin", pin],
    { cwd: new URL("..", import.meta.url), encoding: "utf8" });
  assert.equal(pass.status, 0, pass.stdout + pass.stderr);
  writeFileSync(file, JSON.stringify(settled));
  const fail = spawnSync(process.execPath,
    ["verifier/verify.mjs", file, "--pin", pin],
    { cwd: new URL("..", import.meta.url), encoding: "utf8" });
  assert.equal(fail.status, 1);
  assert.match(fail.stdout, /NOT VERIFIED/);
  const usage = spawnSync(process.execPath, ["verifier/verify.mjs"],
    { cwd: new URL("..", import.meta.url), encoding: "utf8" });
  assert.equal(usage.status, 2);
});

test("public key endpoint: JWKS kid is fingerprint, ephemeral labelled, configured cached", async () => {
  delete process.env.FAIRTABLE_AUDIT_PRIVATE_KEY;
  const res = await call(publicKeyHandler, {});
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.kind, "fairtable-public-key-v1");
  assert.equal(res.body.kid, res.body.publicKeyFingerprint);
  assert.match(res.body.kid, /^[0-9a-f]{64}$/);
  assert.equal(res.body.keySource, "ephemeral-prototype");
  assert.equal(res.headers["Cache-Control"], "no-store",
    "ephemeral key must not be cached as if stable");
  assert.match(res.body.note, /changes when the instance restarts/);
  const jwk = res.body.jwks.keys[0];
  assert.equal(core.validateJwks(res.body.jwks, res.body.kid).ok, true);
  const der = crypto.createPublicKey(res.body.publicKey)
    .export({ format: "der", type: "spki" });
  assert.equal(crypto.createHash("sha256").update(der).digest("hex"),
    res.body.kid);
  assert.ok(Buffer.from(jwk.x, "base64url").equals(der.subarray(12)),
    "JWKS x is the raw public key bytes");
  assert.equal(jwk.d, undefined, "no private material in JWKS");

  const jwksOnly = await call(publicKeyHandler,
    { url: "/api/public-key?format=jwks" });
  assert.deepEqual(Object.keys(jwksOnly.body), ["keys"]);
  assert.equal(jwksOnly.headers["Content-Type"],
    "application/jwk-set+json; charset=utf-8");
  const post = await call(publicKeyHandler, { method: "POST" });
  assert.equal(post.statusCode, 405);

  const pair = crypto.generateKeyPairSync("ed25519");
  process.env.FAIRTABLE_AUDIT_PRIVATE_KEY = pair.privateKey.export(
    { format: "pem", type: "pkcs8" }).toString();
  try {
    const configured = await call(publicKeyHandler, {});
    assert.equal(configured.body.keySource, "configured-key");
    assert.equal(configured.headers["Cache-Control"], "public, max-age=300");
    const again = await call(publicKeyHandler, {});
    assert.equal(again.body.kid, configured.body.kid,
      "configured kid is stable across calls");
  } finally {
    delete process.env.FAIRTABLE_AUDIT_PRIVATE_KEY;
  }
  const vercel = JSON.parse(read("vercel.json"));
  assert.ok(vercel.rewrites.some((rewrite) =>
    rewrite.source === "/.well-known/jwks.json" &&
    rewrite.destination === "/api/public-key?format=jwks"));
});

test("payment attestation: prepared only after both approvals, memo and deep link bound", () => {
  const { sample, sheet } = approvedSample();
  const pending = core.buildPaymentAttestation({ sheet: sample.sheet });
  assert.equal(pending.ok, false);
  assert.match(pending.reason, /Both people must approve/);
  const oneSide = core.decideDealSheet(sample.sheet, "approved", "brand").sheet;
  assert.equal(core.buildPaymentAttestation({ sheet: oneSide }).ok, false);
  assert.equal(core.buildPaymentAttestation(
    { sheet, rail: "carrier-pigeon" }).ok, false);

  for (const rail of ["bank-transfer", "mobile-money", "payment-link"]) {
    const prepared = core.buildPaymentAttestation({ sheet, rail,
      preparedAt: "2026-12-23T00:00:00.000Z" });
    assert.equal(prepared.ok, true, rail);
    const attestation = prepared.attestation;
    assert.equal(attestation.status, "prepared-not-settled");
    assert.equal(attestation.settlementClaimed, false);
    assert.equal(attestation.rail.memoField, "transfer_id");
    assert.match(attestation.transfer_id, /^ft_[0-9a-f]{24}$/);
    assert.ok(attestation.memo.includes(attestation.transfer_id));
    assert.equal(attestation.deepLink,
      "verify.html#payment-" + attestation.transfer_id);
    assert.deepEqual(core.parsePaymentDeepLink(attestation.deepLink), {
      page: "verify.html", anchor: "payment-" + attestation.transfer_id,
      transferId: attestation.transfer_id, href: attestation.deepLink });
    assert.equal(attestation.milestones.reduce(
      (sum, m) => sum + m.amount, 0), sheet.price);
    assert.equal(attestation.accountDetailsCollected, false);
    assert.ok(!/accountNumber|iban|cardNumber|buyerMax|sellerMin/
      .test(JSON.stringify(attestation)));
    assert.equal(core.verifyPaymentAttestation(attestation, { sheet }).ok, true);
    const edited = JSON.parse(JSON.stringify(attestation));
    edited.milestones[0].amount += 1;
    assert.equal(core.verifyPaymentAttestation(edited, { sheet }).ok, false);
  }
  const first = core.buildPaymentAttestation({ sheet }).attestation;
  const second = core.buildPaymentAttestation({ sheet,
    preparedAt: "2027-01-01T00:00:00.000Z" }).attestation;
  assert.equal(first.transfer_id, second.transfer_id,
    "repreparing the same approved sheet is idempotent");
  assert.equal(core.parsePaymentDeepLink(
    "verify.html#payment-ft_123"), null);
  assert.equal(core.parsePaymentDeepLink(
    "verify.html?buyerMax=1#payment"), null);
  assert.equal(core.parsePaymentDeepLink("evil.html#payment"), null);
  assert.match(first.note, /Prepared, not settled/);
  assert.match(first.note, /has not initiated, received or confirmed/);
});

test("verification bundle: cross binding holds, edited parts fail", async () => {
  const { bundle } = await signedBundle();
  assert.equal(core.verifyVerificationBundle(bundle).ok, true);
  const edited = JSON.parse(JSON.stringify(bundle));
  edited.paymentAttestation.totalAmount += 1;
  rehashBundle(edited);
  assert.equal(core.verifyVerificationBundle(edited).ok, false);
  const wrongJwks = JSON.parse(JSON.stringify(bundle));
  wrongJwks.publicKey.jwks.keys[0].kid = "0".repeat(64);
  rehashBundle(wrongJwks);
  assert.equal(core.verifyVerificationBundle(wrongJwks).ok, false);
  assert.equal(core.validateJwks({ keys: [{ kty: "RSA", crv: "Ed25519",
    x: "A".repeat(43), kid: "0".repeat(64) }] }).ok, false);
  assert.equal(core.validateJwks({ keys: [{ kty: "OKP", crv: "Ed25519",
    x: "A".repeat(43), kid: "0".repeat(64), d: "secret" }] }).ok, false);
});

test("property fuzz: 10000 configs, named properties, committed report matches", () => {
  const report = core.runPropertyFuzz({});
  assert.equal(report.seed, 20261224);
  assert.equal(report.configs, 10000);
  assert.deepEqual(report.outcomes,
    { deal: 5956, "no-deal": 2044, blocked: 2000, invalid: 0 });
  assert.equal(report.totalChecks, 56655);
  assert.equal(report.totalPassed, 56655);
  assert.equal(report.totalFailed, 0);
  assert.deepEqual(report.failures, []);
  assert.deepEqual(Object.fromEntries(report.properties.map(
    (row) => [row.key, row.cases])), {
    "arbiter-bounds": 10000, "determinism": 10000, "privacy": 10000,
    "terms-gate": 10000, "milestone-sum": 5956,
    "approval-binding": 5956, "audit-tamper": 2000,
    "payment-prepared": 743, "capability-attenuation": 2000 });
  assert.equal(core.verifyPropertyFuzzReport(report).ok, true);
  assert.ok(!JSON.stringify(report).includes('"buyerMax"'));
  assert.match(report.limits, /not a proof/);
  assert.match(report.limits, /not official conformance/);

  const committed = JSON.parse(read("reports/fuzz-report.json"));
  assert.equal(committed.report.reportHash, report.reportHash,
    "committed report is the same run the code reproduces");
  assert.equal(committed.report.configs, 10000);
  assert.match(committed.run.command, /--configs 10000/);
  const log = read("reports/fuzz.log");
  assert.match(log, /configs: 10000/);
  assert.match(log, /checks: 56655\/56655 passed, 0 failed/);
  assert.match(log, new RegExp("reportHash: " + report.reportHash));
  assert.match(log, /RESULT PASS/);

  const whole = core.runPropertyFuzz({ configs: 1000 });
  const first = core.runPropertyFuzz({ configs: 500, startIndex: 0 });
  const second = core.runPropertyFuzz({ configs: 500, startIndex: 500 });
  for (const row of whole.properties) {
    const a = first.properties.find((item) => item.key === row.key);
    const b = second.properties.find((item) => item.key === row.key);
    assert.equal(a.cases + b.cases, row.cases, row.key + " chunk cases");
    assert.equal(a.passed + b.passed, row.passed, row.key + " chunk passes");
  }
  assert.equal(core.runPropertyFuzz({ configs: 250 }).reportHash,
    core.runPropertyFuzz({ configs: 250 }).reportHash,
    "same seed, same report hash");
  const edited = JSON.parse(JSON.stringify(report));
  edited.totalPassed += 1;
  assert.equal(core.verifyPropertyFuzzReport(edited).ok, false);
});

test("ci and report page: workflow, log upload, verify sections wired", () => {
  const workflow = read(".github/workflows/fairtable.yml");
  for (const text of ["actions/checkout@v4", "actions/setup-node@v4",
    "node-version: 20", "npm test",
    "node verifier/verify.mjs --self-test", "npm run fuzz",
    "actions/upload-artifact@v4", "reports/fuzz.log",
    "reports/fuzz-report.json"]) {
    assert.ok(workflow.includes(text), text);
  }
  const pkg = JSON.parse(read("package.json"));
  assert.match(pkg.scripts.fuzz, /scripts\/fuzz\.mjs/);
  assert.match(pkg.scripts.test, /review98-4\.test\.mjs/);
  const page = read("verify.html");
  for (const id of ["verifier", "public-key", "payment", "fuzz",
    "download-bundle", "sign-sample-bundle", "bundle-paste",
    "verify-bundle-paste", "fetch-public-key", "copy-pin",
    "payment-rail", "payment-transfer-id", "prepare-payment",
    "copy-memo", "payment-deep-link", "run-fuzz", "export-fuzz",
    "fuzz-output", "fuzz-progress", "menu-button", "theme-button"]) {
    assert.ok(page.includes('id="' + id + '"'), id);
  }
  for (const text of ["Prepared, not settled", "transfer_id",
    "api/public-key", ".well-known/jwks.json", "10,000",
    "No official conformance is claimed", "reports/fuzz.log",
    ".github/workflows/fairtable.yml"]) {
    assert.ok(page.includes(text), text);
  }
  const verifyJs = read("verify.js");
  for (const text of ["buildVerificationBundle", "buildPaymentAttestation",
    "validateJwks", "runPropertyFuzz", "reports/fuzz-report.json",
    "parsePaymentDeepLink", "verifySignedManifestClient"]) {
    assert.ok(verifyJs.includes(text), text);
  }
  assert.ok(!verifyJs.includes("localStorage"),
    "bundle and key state stay in page memory");
});

test("pages: verify in every menu, hamburger only on mobile, small arrows, no em dash", () => {
  const pages = ["index.html", "brief.html", "offer.html", "checks.html",
    "arbiter.html", "deal-sheet.html", "audit.html", "trust.html",
    "conformance.html", "judge.html", "invariants.html", "verify.html"];
  for (const page of pages) {
    const html = read(page);
    assert.ok(html.includes('href="verify.html"'), page + " verify link");
    assert.equal((html.match(/class="menu-arrow"/g) || []).length, page === "index.html" ? 14 : 13, /* 12 pages plus New tools, plus Blind midpoint on home, super feature cycle */
      page + " menu arrows");
    assert.ok(!html.includes("\u2014"), page + " em dash");
  }
  const styles = read("styles.css");
  assert.ok(styles.includes(".menu-arrow{width:14px;height:14px"),
    "menu arrows stay small");
  assert.ok(styles.includes(".menu-nav a span{max-width:calc(50vw - 24px)}"),
    "menu words within half the page");
  assert.ok(styles.includes(".topnav,.btn-topbar-cta{display:none}"),
    "mobile nav is hamburger only");
  for (const file of ["verify.html", "verify.js", "verifier/verify.mjs",
    "verifier/README.md", "api/public-key.js", "scripts/fuzz.mjs",
    "core.js", "styles.css", "reports/fuzz.log"]) {
    assert.ok(!read(file).includes("\u2014"), file + " em dash");
  }
  assert.ok(read("deal-sheet.html").includes("verify.html#payment"));
  assert.ok(read("audit.html").includes("verify.html#public-key"));
  assert.ok(read("invariants.html").includes("verify.html#fuzz"));
});
