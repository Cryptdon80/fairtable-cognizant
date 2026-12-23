"use strict";
const core = require("../core.js");
const { unseal, readBody, rateLimited } = require("./_seal.js");
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only." });
  if (rateLimited(req)) return res.status(429).json({ ok: false, error: "Too many requests. Wait a minute." });
  try {
    const body = await readBody(req);
    const buyerMax = unseal(body.brandToken, "brand");
    const sellerMin = unseal(body.creatorToken, "creator");
    const briefCheck = core.validateBrief(body.brief);
    if (!briefCheck.ok) return res.status(400).json({ ok: false, error: briefCheck.errors.join(" ") });
    const state = body.negotiation && typeof body.negotiation === "object"
      ? body.negotiation : core.createNegotiationState();
    const run = core.runNegotiation(state, body.brief, body.offer,
      { buyerMax, sellerMin, currency: "NGN" });
    /* Only public outcome leaves the server. Raw mandates never return. */
    return res.status(200).json(core.sanitizeForPublic({ ok: true, serverArbiter: true,
      state: run.state, result: run.result, checklist: run.checklist,
      attemptsUsed: run.attemptsUsed, totalAttemptsUsed: run.totalAttemptsUsed,
      evidence: core.assessEvidenceSet(body.offer && body.offer.evidence) }));
  } catch (e) {
    return res.status(400).json({ ok: false, error: "Sealed mandates could not be opened. Re-lock both figures and run again." });
  }
};
