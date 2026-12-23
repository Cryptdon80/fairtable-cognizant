"use strict";
const core = require("../core.js");
const { unseal, readBody, rateLimited } = require("./_seal.js");
/* Idempotency ledger for this server instance. A retry with the same key
   and the same request replays the stored public response and consumes no
   second probing attempt. The same key with a different request conflicts.
   The claim is synchronous after the body is read, so parallel duplicates
   in one instance cannot both run. Across instances this needs a shared
   store with a unique key. That is a stated prototype limit. */
const idempotencyLedger = core.createIdempotencyLedger();
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only." });
  if (rateLimited(req)) return res.status(429).json({ ok: false, error: "Too many requests. Wait a minute." });
  let claimedKey = null;
  try {
    const body = await readBody(req);
    const idempotencyKey = String(
      (req.headers && req.headers["idempotency-key"]) || body.idempotencyKey || "");
    if (idempotencyKey) {
      const requestHash = core.requestFingerprint({
        brandToken: body.brandToken, creatorToken: body.creatorToken,
        brief: body.brief, offer: body.offer, negotiation: body.negotiation || null });
      const claim = core.claimIdempotency(
        idempotencyLedger, idempotencyKey, requestHash);
      if (claim.status === "replay") {
        return res.status(200).json({ ...claim.response, idempotentReplay: true });
      }
      if (claim.status === "conflict") {
        return res.status(409).json({ ok: false, error: claim.reason });
      }
      if (claim.status === "in-flight") {
        return res.status(409).json({ ok: false, error: claim.reason + " Retry with the same key." });
      }
      if (claim.status === "invalid") {
        return res.status(400).json({ ok: false, error: claim.reason });
      }
      claimedKey = idempotencyKey;
    }
    const buyerMax = unseal(body.brandToken, "brand");
    const sellerMin = unseal(body.creatorToken, "creator");
    const briefCheck = core.validateBrief(body.brief);
    if (!briefCheck.ok) {
      if (claimedKey) core.releaseIdempotency(idempotencyLedger, claimedKey);
      return res.status(400).json({ ok: false, error: briefCheck.errors.join(" ") });
    }
    const state = body.negotiation && typeof body.negotiation === "object"
      ? body.negotiation : core.createNegotiationState();
    const run = core.runNegotiation(state, body.brief, body.offer,
      { buyerMax, sellerMin, currency: "NGN" });
    /* Only public outcome leaves the server. Raw mandates never return. */
    const response = core.sanitizeForPublic({ ok: true, serverArbiter: true,
      state: run.state, result: run.result, checklist: run.checklist,
      attemptsUsed: run.attemptsUsed, totalAttemptsUsed: run.totalAttemptsUsed,
      idempotentReplay: false,
      evidence: core.assessEvidenceSet(body.offer && body.offer.evidence) });
    if (claimedKey) core.completeIdempotency(idempotencyLedger, claimedKey, response);
    return res.status(200).json(response);
  } catch (e) {
    if (claimedKey) core.releaseIdempotency(idempotencyLedger, claimedKey);
    return res.status(400).json({ ok: false, error: "Sealed mandates could not be opened. Re-lock both figures and run again." });
  }
};
