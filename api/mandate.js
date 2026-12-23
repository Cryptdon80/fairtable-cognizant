"use strict";
const core = require("../core.js");
const { seal, readBody, rateLimited } = require("./_seal.js");
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only." });
  if (rateLimited(req)) return res.status(429).json({ ok: false, error: "Too many requests. Wait a minute." });
  try {
    const body = await readBody(req);
    const side = body.side === "brand" || body.side === "creator" ? body.side : null;
    const amount = Number(body.amount);
    if (!side || !(amount > 0) || amount > 1e12) return res.status(400).json({ ok: false, error: "Side and a positive amount are required." });
    const salt = require("crypto").randomBytes(16).toString("hex");
    return res.status(200).json({ ok: true, side, token: seal(side, amount),
      commitment: core.mandateCommitment(side, amount, salt),
      note: "Figure sealed server side. Only this token and commitment return to the browser." });
  } catch (e) { return res.status(400).json({ ok: false, error: "Mandate could not be sealed." }); }
};
