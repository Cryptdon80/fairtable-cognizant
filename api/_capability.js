"use strict";
const crypto = require("crypto");
const core = require("../core.js");
/* Capability URL tokens. The token is a bearer grant carried in the URL
   fragment, so browsers do not send it to the server on page load. The
   holder posts it back only for the named action. HMAC SHA-256 binds the
   claim set. Set FAIRTABLE_CAPABILITY_SECRET in production. Without it an
   ephemeral per instance secret is used and tokens die with the instance.
   Revoked and consumed ids live in this instance only. A shared store
   with a unique key is required before this guards real money or signing. */
let ephemeral = null;
const revoked = new Map();
const consumed = new Map();
function secret() {
  const configured = process.env.FAIRTABLE_CAPABILITY_SECRET ||
    process.env.FAIRTABLE_SEAL_SECRET;
  if (configured) return configured;
  if (!ephemeral) ephemeral = crypto.randomBytes(32).toString("hex");
  return ephemeral;
}
function keySource() {
  return process.env.FAIRTABLE_CAPABILITY_SECRET ||
    process.env.FAIRTABLE_SEAL_SECRET ? "configured-secret" : "ephemeral-prototype";
}
function keyId() {
  return crypto.createHash("sha256")
    .update("fairtable-capability-key|" + secret()).digest("hex").slice(0, 12);
}
function prune(map, nowSeconds) {
  for (const [jti, exp] of map) if (exp <= nowSeconds) map.delete(jti);
}
function mint(claims) {
  const clean = core.capabilityClaims(claims);
  if (!clean) throw new Error("bad claims");
  const payload = Buffer.from(JSON.stringify(clean), "utf8").toString("base64url");
  const mac = crypto.createHmac("sha256", secret())
    .update("ftcap1." + payload).digest("base64url");
  return { token: "ftcap1." + payload + "." + mac, claims: clean,
    keyId: keyId(), keySource: keySource() };
}
function verify(token, options) {
  options = options || {};
  const parts = String(token || "").split(".");
  if (parts.length !== 3 || parts[0] !== "ftcap1") {
    return { ok: false, claims: null, reasons: ["Capability token format is not recognised."] };
  }
  const expected = crypto.createHmac("sha256", secret())
    .update("ftcap1." + parts[1]).digest();
  let supplied;
  try { supplied = Buffer.from(parts[2], "base64url"); } catch (e) { supplied = Buffer.alloc(0); }
  if (supplied.length !== expected.length ||
      !crypto.timingSafeEqual(supplied, expected)) {
    return { ok: false, claims: null, reasons: ["Capability signature does not verify."] };
  }
  let claims;
  try { claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")); }
  catch (e) { return { ok: false, claims: null, reasons: ["Capability claims do not parse."] }; }
  const nowSeconds = Math.floor(Date.now() / 1000);
  prune(revoked, nowSeconds);
  prune(consumed, nowSeconds);
  return core.validateCapabilityClaims(claims, {
    nowSeconds, audience: options.audience, subject: options.subject,
    requiredScope: options.requiredScope,
    revokedJtis: [...revoked.keys()], consumedJtis: [...consumed.keys()]
  });
}
function consume(token, options) {
  /* Verify and mark consumed with no await between them, so parallel
     requests in one instance cannot both spend a single use grant. */
  const checked = verify(token, options);
  if (!checked.ok) return checked;
  if (!checked.claims.singleUse) {
    return { ok: false, claims: checked.claims,
      reasons: ["This capability is not single use, so there is nothing to consume."] };
  }
  if (consumed.has(checked.claims.jti)) {
    return { ok: false, claims: checked.claims,
      reasons: ["Single use capability has already been consumed."] };
  }
  consumed.set(checked.claims.jti, checked.claims.exp);
  return { ok: true, claims: checked.claims, reasons: [], consumed: true };
}
function revoke(token) {
  const checked = verify(token, {});
  if (!checked.ok && !checked.claims) return checked;
  const claims = checked.claims;
  revoked.set(claims.jti, claims.exp);
  return { ok: true, claims, reasons: [], revoked: true };
}
module.exports = { mint, verify, consume, revoke, keyId, keySource };
