#!/usr/bin/env node
/*
 * FairTable independent verifier. Zero dependencies.
 *
 * This file deliberately does not import core.js or any FairTable code.
 * It reimplements the public formats from their stated rules using only
 * the Node standard library, so a bug or a lie in the app cannot talk
 * the verifier into a pass. Copy this one file anywhere with Node 18 or
 * later and run it offline:
 *
 *   node verify.mjs bundle.json
 *   node verify.mjs bundle.json --jwks jwks.json --pin <64 hex fingerprint>
 *   node verify.mjs --self-test
 *
 * Exit code 0 means every supplied check passed. Exit code 1 means a
 * check failed. Exit code 2 means the command itself was malformed.
 *
 * What a pass means, and what it does not:
 * - Receipt, sheet, audit chain, manifest and payment hashes recompute.
 * - The Ed25519 manifest signature verifies under the carried public
 *   key, the JWKS key matches that key byte for byte, and the kid is
 *   the key fingerprint. With --pin, the fingerprint also matches the
 *   value you pinned through a channel you already trust. Without a
 *   pin, integrity is proven and signer identity is not.
 * - The payment attestation is prepared, not settled. This verifier
 *   never claims money moved. Settlement lives on the payment rail
 *   record carrying the transfer_id in its memo field.
 * - Nothing here is official Open Agentic Web conformance.
 */
import crypto from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const PRIVATE_KEYS = ["buyerMax", "sellerMin", "privateMax", "privateMin",
  "maxBudget", "minPrice", "privateLimit", "privateMandate"];

function isObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function canonical(value) {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (isObject(value)) {
    return "{" + Object.keys(value).sort().map((key) =>
      JSON.stringify(key) + ":" + canonical(value[key])).join(",") + "}";
  }
  return JSON.stringify(value === undefined ? null : value);
}
function sha256(text) {
  return crypto.createHash("sha256").update(String(text), "utf8").digest("hex");
}
function without(object, key) {
  const copy = {};
  for (const name of Object.keys(object)) if (name !== key) copy[name] = object[name];
  return copy;
}
function hasPrivateKey(value) {
  const text = JSON.stringify(value);
  return PRIVATE_KEYS.some((key) => text.includes('"' + key + '"'));
}

class Checks {
  constructor() { this.rows = []; }
  add(name, ok, detail) { this.rows.push({ name, ok: ok === true, detail }); }
  warn(name, detail) { this.rows.push({ name, ok: true, warn: true, detail }); }
  get ok() { return this.rows.every((row) => row.ok); }
}

function sheetFingerprint(sheet) {
  const rest = {};
  for (const key of Object.keys(sheet)) {
    if (!["fingerprint", "version", "status", "approvals",
      "decidedBy", "decidedFingerprint"].includes(key)) rest[key] = sheet[key];
  }
  return sha256(canonical(rest)).slice(0, 16);
}
function verifySheet(checks, sheet, label) {
  const ok = isObject(sheet) && typeof sheet.fingerprint === "string" &&
    sheetFingerprint(sheet) === sheet.fingerprint;
  checks.add(label + " fingerprint", ok,
    "Sheet terms and price recompute to the stated fingerprint.");
  return ok;
}
function verifyAudit(checks, audit) {
  let ok = Array.isArray(audit) && audit.length > 0;
  let prevHash = "genesis";
  const seen = new Set();
  if (Array.isArray(audit)) {
    audit.forEach((entry, index) => {
      if (!isObject(entry) || entry.seq !== index + 1 ||
          entry.prevHash !== prevHash || seen.has(entry.hash) ||
          sha256(canonical(without(entry, "hash"))).slice(0, 16) !== entry.hash ||
          !entry.type || !entry.summary ||
          (entry.at != null && !Number.isFinite(new Date(entry.at).getTime()))) {
        ok = false;
      }
      if (isObject(entry)) { seen.add(entry.hash); prevHash = entry.hash; }
    });
  }
  checks.add("Audit chain", ok,
    "Every event sequence, previous hash link and entry hash recomputes. Editing an old entry breaks the chain.");
  return { ok, head: prevHash, count: Array.isArray(audit) ? audit.length : 0 };
}
function verifyReceipt(checks, receipt) {
  if (!isObject(receipt) || receipt.kind !== "fairtable-receipt-v1") {
    checks.add("Receipt kind", false, "Not a FairTable receipt.");
    return null;
  }
  checks.add("Receipt hash",
    sha256(canonical(without(receipt, "receiptHash"))).slice(0, 32) === receipt.receiptHash,
    "Whole receipt contents match its hash.");
  checks.add("Receipt issued time",
    !!receipt.issuedAt && Number.isFinite(new Date(receipt.issuedAt).getTime()),
    "Receipt carries a valid issued time.");
  if (receipt.sheet) verifySheet(checks, receipt.sheet, "Deal sheet");
  else checks.add("Deal sheet fingerprint", false, "Receipt carries no deal sheet.");
  const audit = verifyAudit(checks, receipt.audit);
  const commitments = receipt.mandateCommitments;
  checks.add("Mandate commitments present", isObject(commitments) &&
    ["brand", "creator"].every((side) =>
      typeof commitments[side] === "string" &&
      /^[0-9a-f]{16,64}$/i.test(commitments[side])),
    "Both salted mandate commitments are present. The figures are not.");
  return { sheet: receipt.sheet || null, audit, commitments };
}
function verifySignedManifest(checks, envelope, context, options) {
  if (!isObject(envelope) ||
      envelope.kind !== "fairtable-signed-audit-manifest-v1" ||
      envelope.algorithm !== "Ed25519" || !isObject(envelope.manifest) ||
      envelope.manifest.kind !== "fairtable-audit-manifest-v1") {
    checks.add("Signed manifest envelope", false,
      "Not an Ed25519 FairTable signed audit manifest envelope.");
    return null;
  }
  const manifest = envelope.manifest;
  checks.add("Manifest hash",
    sha256(canonical(without(manifest, "manifestHash"))) === manifest.manifestHash,
    "Manifest contents match its SHA-256 hash.");
  checks.add("Manifest expiry",
    !!manifest.issuedAt && Number.isFinite(new Date(manifest.issuedAt).getTime()) &&
    (!manifest.expiresAt ||
      Date.now() < new Date(manifest.expiresAt).getTime()),
    "Manifest issued time is valid and it has not expired.");
  if (context && context.sheet) {
    checks.add("Manifest sheet binding",
      manifest.sheetFingerprint === context.sheet.fingerprint,
      "Manifest binds the receipt sheet fingerprint.");
  }
  if (context && context.audit) {
    checks.add("Manifest audit binding",
      manifest.auditHead === context.audit.head &&
      manifest.auditCount === context.audit.count && context.audit.ok,
      "Manifest binds the verified audit head and event count.");
  }
  if (context && context.commitments) {
    checks.add("Manifest commitment binding", isObject(manifest.commitments) &&
      manifest.commitments.brand === context.commitments.brand &&
      manifest.commitments.creator === context.commitments.creator,
      "Manifest binds both mandate commitments from the receipt.");
  }

  let publicKey = null;
  let der = null;
  try {
    publicKey = crypto.createPublicKey(String(envelope.publicKey || ""));
    der = publicKey.export({ format: "der", type: "spki" });
  } catch { publicKey = null; }
  const ed25519Prefix = Buffer.from(
    [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x03, 0x21, 0x00]);
  checks.add("Public key shape", !!der && der.length === 44 &&
    der.subarray(0, 12).equals(ed25519Prefix),
    "Public key is a 44 byte Ed25519 subject public key info. Other key types are refused.");
  const fingerprint = der
    ? crypto.createHash("sha256").update(der).digest("hex") : null;
  checks.add("Stated fingerprint recomputed", !!fingerprint &&
    (!envelope.publicKeyFingerprint ||
      envelope.publicKeyFingerprint === fingerprint) &&
    (!envelope.kid || envelope.kid === fingerprint),
    "Recomputed SHA-256 fingerprint matches the stated fingerprint and kid.");
  if (options.pin) {
    const pin = String(options.pin).toLowerCase().replace(/[^0-9a-f]/g, "");
    checks.add("Pinned fingerprint",
      /^[0-9a-f]{64}$/.test(pin) && fingerprint === pin,
      "Recomputed fingerprint matches the fingerprint you pinned through a trusted channel. This ties the signature to a signer.");
  } else {
    checks.warn("Pinned fingerprint",
      "No pin supplied, so a pass proves integrity under the carried key only, not signer identity. Re-run with --pin and the fingerprint from a channel you already trust.");
  }
  let signatureOk = false;
  try {
    const signature = Buffer.from(String(envelope.signature || ""), "base64url");
    signatureOk = signature.length === 64 && !!publicKey && crypto.verify(
      null,
      Buffer.from("fairtable-audit-manifest-v1\n" + canonical(manifest), "utf8"),
      publicKey, signature);
  } catch { signatureOk = false; }
  checks.add("Ed25519 signature", signatureOk,
    "Signature verifies over the canonical manifest payload, recomputed here with no FairTable code.");
  if (envelope.keySource === "ephemeral-prototype") {
    checks.warn("Key source",
      "Ephemeral prototype key. Its fingerprint changes when the server instance restarts. Pin a configured key before relying on signer identity.");
  }
  return { fingerprint, rawPublicKey: der ? der.subarray(12) : null };
}
function verifyJwks(checks, jwks, signed) {
  const keys = isObject(jwks) && Array.isArray(jwks.keys) ? jwks.keys : null;
  const key = keys && keys.length ? keys[0] : null;
  checks.add("JWKS shape", !!key && key.kty === "OKP" && key.crv === "Ed25519" &&
    /^[A-Za-z0-9_-]{43}$/.test(String(key.x || "")) &&
    /^[0-9a-f]{64}$/.test(String(key.kid || "")) &&
    (!key.use || key.use === "sig") && (!key.alg || key.alg === "EdDSA") &&
    !key.d,
    "JWKS carries one public Ed25519 key, kid as fingerprint, no private material.");
  if (signed && key) {
    let xBytes = null;
    try { xBytes = Buffer.from(String(key.x), "base64url"); } catch { xBytes = null; }
    checks.add("JWKS matches signed manifest key", !!xBytes &&
      !!signed.rawPublicKey && xBytes.equals(signed.rawPublicKey) &&
      key.kid === signed.fingerprint,
      "JWKS x value is byte for byte the public key that signed the manifest, and the kid is its fingerprint.");
  } else if (key) {
    checks.warn("JWKS matches signed manifest key",
      "No signed manifest supplied, so the JWKS key was shape checked only.");
  }
}
function paymentTransferId(sheet) {
  return "ft_" + sha256(canonical({
    sheetFingerprint: sheet.fingerprint, version: sheet.version,
    price: sheet.price, currency: sheet.currency,
    milestones: sheet.milestones })).slice(0, 24);
}
function verifyPayment(checks, attestation, sheet) {
  if (!isObject(attestation) ||
      attestation.kind !== "fairtable-payment-attestation-v1") {
    checks.add("Payment attestation kind", false,
      "Not a FairTable payment attestation.");
    return;
  }
  const milestones = Array.isArray(attestation.milestones)
    ? attestation.milestones : [];
  const total = milestones.reduce((sum, m) => sum + ((m && m.amount) || 0), 0);
  checks.add("Payment attestation hash",
    sha256(canonical(without(attestation, "attestationHash"))) ===
      attestation.attestationHash,
    "Attestation contents match its SHA-256 hash.");
  checks.add("Prepared, not settled",
    attestation.status === "prepared-not-settled" &&
    attestation.settlementClaimed === false &&
    milestones.every((m) => m.status === "prepared-not-settled"),
    "Prepared only. No settlement is claimed here or for any milestone. Settlement must be read from the rail record carrying the transfer_id memo.");
  checks.add("Transfer id memo",
    /^ft_[0-9a-f]{24}$/.test(String(attestation.transfer_id || "")) &&
    String(attestation.memo || "").includes(attestation.transfer_id) &&
    isObject(attestation.rail) && attestation.rail.memoField === "transfer_id" &&
    attestation.deepLink === "verify.html#payment-" + attestation.transfer_id &&
    milestones.every((m, index) =>
      m.transfer_id === attestation.transfer_id + "-" + (index + 1) &&
      String(m.memo || "").includes(m.transfer_id)),
    "Memo and deep link carry the transfer_id. Each milestone memo carries its suffix.");
  checks.add("Payment milestone total", milestones.length > 0 &&
    total === attestation.totalAmount &&
    attestation.totalAmountMinor === Math.round(attestation.totalAmount * 100),
    "Milestone amounts add up to the attestation total.");
  checks.add("No account details",
    attestation.accountDetailsCollected === false &&
    !/accountNumber|bankAccount|iban|routingNumber|cardNumber/i
      .test(JSON.stringify(attestation)),
    "No bank account, card or routing detail is carried.");
  if (sheet) {
    checks.add("Payment sheet binding",
      sheet.status === "approved" &&
      attestation.sheetFingerprint === sheet.fingerprint &&
      attestation.totalAmount === sheet.price &&
      attestation.currency === sheet.currency &&
      attestation.transfer_id === paymentTransferId(sheet) &&
      milestones.length === sheet.milestones.length &&
      milestones.every((m, index) =>
        m.amount === sheet.milestones[index].amount &&
        m.percent === sheet.milestones[index].percent &&
        m.label === sheet.milestones[index].label),
      "Attestation binds the approved sheet, price, milestones and deterministic transfer_id.");
  } else {
    checks.warn("Payment sheet binding",
      "No receipt sheet supplied, so the attestation was checked internally only. Supply the bundle to bind it to the approved sheet.");
  }
}

export function verifyDocument(document, options = {}) {
  const checks = new Checks();
  if (!isObject(document)) {
    checks.add("Document", false, "Input must be a JSON object.");
    return { ok: false, checks: checks.rows };
  }
  checks.add("No private mandate keys", !hasPrivateKey(document),
    "Private mandate fields are absent from the whole document.");
  let context = null;
  let signed = null;
  if (document.kind === "fairtable-verification-bundle-v1") {
    checks.add("Bundle hash",
      sha256(canonical(without(document, "bundleHash"))) === document.bundleHash,
      "Bundle contents match its SHA-256 hash.");
    if (document.receipt) context = verifyReceipt(checks, document.receipt);
    else checks.warn("Receipt", "Bundle carries no receipt.");
    if (document.signedManifest) {
      signed = verifySignedManifest(checks, document.signedManifest, context, options);
    } else {
      checks.warn("Signed manifest",
        "Bundle carries no signed manifest, so no signature was verified. Sign on the Audit page with the server reachable, then export again.");
    }
    if (document.paymentAttestation) {
      verifyPayment(checks, document.paymentAttestation,
        context ? context.sheet : null);
    } else {
      checks.warn("Payment attestation", "Bundle carries no payment attestation.");
    }
    const jwks = options.jwks ||
      (document.publicKey && document.publicKey.jwks) || null;
    if (jwks) verifyJwks(checks, jwks, signed);
    else checks.warn("JWKS", "No JWKS supplied in the bundle or with --jwks.");
  } else if (document.kind === "fairtable-receipt-v1") {
    verifyReceipt(checks, document);
  } else if (document.kind === "fairtable-signed-audit-manifest-v1") {
    signed = verifySignedManifest(checks, document, null, options);
    if (options.jwks) verifyJwks(checks, options.jwks, signed);
  } else if (document.kind === "fairtable-payment-attestation-v1") {
    verifyPayment(checks, document, null);
  } else {
    checks.add("Document kind", false,
      "Kind must be a verification bundle, receipt, signed audit manifest or payment attestation.");
  }
  return { ok: checks.ok, checks: checks.rows };
}

/* Self test fixtures are built here, from the stated formats, with a
   fresh ephemeral key that is never written anywhere. */
function selfTestBundle() {
  const at = new Date().toISOString();
  const sheet = { version: 1, status: "approved", currency: "NGN",
    price: 150000, brandBrief: "Sample brief", creatorName: "Sample creator",
    deliverables: "5 x short product clips", format: "Vertical 9:16",
    captions: true, deadlineDays: 3, deliveryDays: 3, revisions: 1,
    usageDays: 30, usageType: "Paid social", exclusivityDays: 14,
    sourceFilesIncluded: true, feedbackDays: 2,
    cancellationTerms: "Either side may cancel before work starts.",
    approvals: { brand: { status: "approved", fingerprint: null },
      creator: { status: "approved", fingerprint: null } },
    milestones: [{ label: "On approval", percent: 40, amount: 60000 },
      { label: "On delivery", percent: 60, amount: 90000 }],
    evidence: [{ claim: "Portfolio", label: "linked", url: null }] };
  sheet.fingerprint = sheetFingerprint(sheet);
  sheet.approvals.brand.fingerprint = sheet.fingerprint;
  sheet.approvals.creator.fingerprint = sheet.fingerprint;
  let audit = [];
  let prevHash = "genesis";
  for (const [type, summary] of [["terms", "Terms checked."],
      ["arbiter", "Fair offer returned."],
      ["sheet", "Sheet " + sheet.fingerprint + " approved by both."]]) {
    const entry = { seq: audit.length + 1, at, type, summary,
      detail: null, prevHash };
    entry.hash = sha256(canonical(entry)).slice(0, 16);
    audit.push(entry);
    prevHash = entry.hash;
  }
  const commitments = { brand: sha256("sample-brand").slice(0, 64),
    creator: sha256("sample-creator").slice(0, 64) };
  const receipt = { kind: "fairtable-receipt-v1", issuedAt: at, sheet,
    audit, mandateCommitments: commitments,
    note: "Self test sample receipt." };
  receipt.receiptHash = sha256(canonical(receipt)).slice(0, 32);
  const manifest = { kind: "fairtable-audit-manifest-v1",
    issuer: "fairtable-self-test", issuedAt: at,
    expiresAt: new Date(Date.now() + 86400000).toISOString(),
    sheetFingerprint: sheet.fingerprint, sheetVersion: 1,
    sheetStatus: "approved", sheetVerified: true, auditHead: prevHash,
    auditCount: audit.length, auditVerified: true, commitments,
    note: "Self test sample manifest." };
  manifest.manifestHash = sha256(canonical(manifest));
  const pair = crypto.generateKeyPairSync("ed25519");
  const der = pair.publicKey.export({ format: "der", type: "spki" });
  const fingerprint = crypto.createHash("sha256").update(der).digest("hex");
  const jwk = pair.publicKey.export({ format: "jwk" });
  const signedManifest = { kind: "fairtable-signed-audit-manifest-v1",
    manifest, algorithm: "Ed25519", kid: fingerprint,
    signature: crypto.sign(null,
      Buffer.from("fairtable-audit-manifest-v1\n" + canonical(manifest), "utf8"),
      pair.privateKey).toString("base64url"),
    publicKey: pair.publicKey.export({ format: "pem", type: "spki" }).toString(),
    publicKeyFingerprint: fingerprint, keySource: "ephemeral-prototype" };
  const transferId = paymentTransferId(sheet);
  const paymentAttestation = {
    kind: "fairtable-payment-attestation-v1",
    status: "prepared-not-settled", settlementClaimed: false,
    preparedAt: at, expiresAt: null, sheetFingerprint: sheet.fingerprint,
    sheetVersion: 1, currency: "NGN", totalAmount: 150000,
    totalAmountMinor: 15000000, payerLabel: "Sample brief",
    payeeLabel: "Sample creator", accountDetailsCollected: false,
    rail: { id: "bank-transfer", name: "Bank transfer with memo",
      memoField: "transfer_id", instruction: "Put transfer_id in the memo." },
    transfer_id: transferId,
    memo: "FairTable " + transferId + " sheet " + sheet.fingerprint,
    deepLink: "verify.html#payment-" + transferId,
    milestones: sheet.milestones.map((m, index) => ({ label: m.label,
      percent: m.percent, amount: m.amount,
      amountMinor: m.amount * 100, currency: "NGN",
      status: "prepared-not-settled",
      transfer_id: transferId + "-" + (index + 1),
      memo: "FairTable " + transferId + "-" + (index + 1) +
        " sheet " + sheet.fingerprint })),
    note: "Prepared, not settled. Self test sample." };
  paymentAttestation.attestationHash = sha256(canonical(paymentAttestation));
  const bundle = { kind: "fairtable-verification-bundle-v1", receipt,
    signedManifest, paymentAttestation,
    publicKey: { kid: fingerprint,
      jwks: { keys: [{ kty: jwk.kty, crv: jwk.crv, x: jwk.x,
        kid: fingerprint, use: "sig", alg: "EdDSA" }] } },
    note: "Self test sample bundle." };
  bundle.bundleHash = sha256(canonical(bundle));
  return { bundle, fingerprint };
}
export function runSelfTest() {
  const { bundle, fingerprint } = selfTestBundle();
  const good = verifyDocument(bundle, { pin: fingerprint });
  const clone = () => JSON.parse(JSON.stringify(bundle));
  const rehashBundle = (doc) => {
    doc.bundleHash = sha256(canonical(without(doc, "bundleHash")));
    return doc;
  };
  const tamperedSheet = clone();
  tamperedSheet.receipt.sheet.price += 1;
  const tamperedManifest = clone();
  tamperedManifest.signedManifest.manifest.auditCount += 1;
  const tamperedPayment = clone();
  tamperedPayment.paymentAttestation.milestones[0].amount += 1;
  const settledClaim = clone();
  settledClaim.paymentAttestation.status = "settled";
  settledClaim.paymentAttestation.settlementClaimed = true;
  settledClaim.paymentAttestation.attestationHash = sha256(canonical(
    without(settledClaim.paymentAttestation, "attestationHash")));
  rehashBundle(settledClaim);
  rehashBundle(tamperedSheet);
  rehashBundle(tamperedManifest);
  rehashBundle(tamperedPayment);
  const cases = [
    { name: "sample bundle with pinned fingerprint passes", ok: good.ok },
    { name: "edited sheet price fails",
      ok: !verifyDocument(tamperedSheet, { pin: fingerprint }).ok },
    { name: "edited manifest count fails",
      ok: !verifyDocument(tamperedManifest, { pin: fingerprint }).ok },
    { name: "edited payment amount fails",
      ok: !verifyDocument(tamperedPayment, { pin: fingerprint }).ok },
    { name: "settled claim fails",
      ok: !verifyDocument(settledClaim, { pin: fingerprint }).ok },
    { name: "wrong pin fails",
      ok: !verifyDocument(bundle, { pin: "0".repeat(64) }).ok }
  ];
  return { ok: cases.every((row) => row.ok), cases,
    checks: good.checks, fingerprint };
}

function printResult(result, asJson) {
  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  for (const row of result.checks || []) {
    console.log((row.warn ? "WARN " : row.ok ? "PASS " : "FAIL ") +
      row.name + ": " + row.detail);
  }
  for (const row of result.cases || []) {
    console.log((row.ok ? "PASS " : "FAIL ") + row.name);
  }
  console.log(result.ok
    ? "VERIFIED. Integrity checks passed. Signer identity needs the pinned fingerprint. Payment is prepared, not settled. No official conformance is claimed."
    : "NOT VERIFIED. A failing check above names why.");
}
function main(argv) {
  const asJson = argv.includes("--json");
  if (argv.includes("--self-test")) {
    const result = runSelfTest();
    printResult(result, asJson);
    return result.ok ? 0 : 1;
  }
  const jwksAt = argv.indexOf("--jwks");
  const pinAt = argv.indexOf("--pin");
  const flagValues = new Set([jwksAt, pinAt]
    .filter((at) => at !== -1).map((at) => at + 1));
  const file = argv.find((arg, index) =>
    !arg.startsWith("--") && !flagValues.has(index));
  if (!file || (jwksAt !== -1 && !argv[jwksAt + 1]) ||
      (pinAt !== -1 && !argv[pinAt + 1])) {
    console.error("Usage: node verify.mjs <bundle.json> [--jwks jwks.json] [--pin fingerprint] [--json]");
    console.error("       node verify.mjs --self-test [--json]");
    return 2;
  }
  let document;
  let jwks = null;
  try {
    document = JSON.parse(readFileSync(file, "utf8"));
    if (jwksAt !== -1) jwks = JSON.parse(readFileSync(argv[jwksAt + 1], "utf8"));
  } catch (error) {
    console.error("Could not read JSON input: " + error.message);
    return 2;
  }
  const result = verifyDocument(document,
    { jwks, pin: pinAt !== -1 ? argv[pinAt + 1] : null });
  printResult(result, asJson);
  return result.ok ? 0 : 1;
}
if (process.argv[1] && import.meta.url ===
    pathToFileURL(resolve(process.argv[1])).href) {
  process.exitCode = main(process.argv.slice(2));
}
