"use strict";
const crypto = require("crypto");
const core = require("../core.js");
const capability = require("./_capability.js");
const { readBody, rateLimited } = require("./_seal.js");
/* Demo issuer. Minting here is unauthenticated, so it is fenced to the
   disclosed sample deal, short lived, and never grants approve:sheet.
   Production minting must sit behind the authenticated owner action for
   the deal, with the same claim model and a shared revocation store. */
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only." });
  if (rateLimited(req)) return res.status(429).json({ ok: false, error: "Too many requests. Wait a minute." });
  try {
    const body = await readBody(req);
    const action = String(body.action || "");
    if (action === "mint") {
      const scopes = Array.isArray(body.scopes) ? body.scopes : [];
      if (body.subject !== "sample-deal") {
        return res.status(403).json({ ok: false,
          error: "Demo issuer only mints for the disclosed sample deal. Production minting needs the authenticated owner action." });
      }
      if (scopes.includes("approve:sheet")) {
        return res.status(403).json({ ok: false,
          error: "Demo issuer never grants approve:sheet. Approval stays a human decision on the exact sheet." });
      }
      const ttl = Math.min(900, Math.max(60, Number(body.ttlSeconds) || 900));
      const minted = capability.mint({ aud: body.audience, sub: body.subject,
        scopes, ttlSeconds: ttl, singleUse: body.singleUse === true,
        jti: "cap-" + crypto.randomBytes(9).toString("hex") });
      return res.status(200).json({ ok: true, action, token: minted.token,
        claims: minted.claims, keyId: minted.keyId, keySource: minted.keySource,
        url: core.capabilityUrl("invariants.html", minted.token),
        note: "Bearer grant. Anyone holding the link can use its scope until expiry, revocation or single use consumption. Keep it in the fragment and share it like a key." });
    }
    if (action === "attenuate") {
      const parent = capability.verify(body.token, {});
      if (!parent.ok) return res.status(403).json({ ok: false, error: parent.reasons.join(" ") });
      const child = core.attenuateCapability(parent.claims, {
        scopes: body.scopes, exp: body.exp,
        singleUse: body.singleUse, jti: "cap-" + crypto.randomBytes(9).toString("hex") });
      if (!child.ok) return res.status(403).json({ ok: false, error: child.reasons.join(" ") });
      const minted = capability.mint(child.claims);
      return res.status(200).json({ ok: true, action, token: minted.token,
        claims: minted.claims, keyId: minted.keyId, keySource: minted.keySource,
        url: core.capabilityUrl("invariants.html", minted.token),
        note: "Child grant only narrows the parent. It cannot widen scope or extend expiry." });
    }
    if (action === "verify" || action === "consume" || action === "revoke") {
      const options = { audience: body.audience, subject: body.subject,
        requiredScope: body.requiredScope };
      const result = action === "verify" ? capability.verify(body.token, options)
        : action === "consume" ? capability.consume(body.token, options)
        : capability.revoke(body.token);
      return res.status(result.ok ? 200 : 403).json(core.sanitizeForPublic({
        ok: result.ok, action, claims: result.claims, reasons: result.reasons,
        consumed: result.consumed === true, revoked: result.revoked === true,
        keyId: capability.keyId(), keySource: capability.keySource(),
        note: "Revoked and consumed ids are held in this server instance only in the prototype." }));
    }
    return res.status(400).json({ ok: false, error: "Action must be mint, attenuate, verify, consume or revoke." });
  } catch (e) {
    return res.status(400).json({ ok: false, error: "Capability request could not be completed." });
  }
};
