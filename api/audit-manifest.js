"use strict";
const core = require("../core.js");
const signing = require("./_audit-signing.js");
const { readBody, rateLimited } = require("./_seal.js");
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ ok: false, error: "POST only." });
  if (rateLimited(req)) return res.status(429).json({ ok: false, error: "Too many requests. Wait a minute." });
  try {
    const body = await readBody(req);
    if (body.action === "sign") {
      const issuedAt = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
      const manifest = core.buildAuditManifest({ sheet: body.sheet,
        audit: body.audit, commitments: body.commitments,
        issuedAt, expiresAt, issuer: body.issuer });
      const structural = core.verifyAuditManifest(manifest,
        { sheet: body.sheet, audit: body.audit,
          commitments: body.commitments, nowIso: issuedAt });
      if (!structural.ok) {
        return res.status(400).json({ ok: false,
          error: "Manifest would not verify against the supplied sheet, audit and commitments, so it was not signed.",
          checks: structural.checks });
      }
      const signed = signing.signManifest(manifest, core.canonicalJson);
      return res.status(200).json(core.sanitizeForPublic({ ok: true,
        kind: "fairtable-signed-audit-manifest-v1", manifest,
        algorithm: signed.algorithm, kid: signed.kid,
        signature: signed.signature,
        publicKey: signed.publicKey,
        publicKeyFingerprint: signed.publicKeyFingerprint,
        keySource: signed.keySource,
        note: signed.keySource === "ephemeral-prototype"
          ? "Signed with an ephemeral prototype key for this server instance. The fingerprint changes when the instance restarts, so pin a configured key before relying on signer identity."
          : "Signed with the configured audit key. Pin the public key fingerprint through a trusted channel." }));
    }
    if (body.action === "verify") {
      const envelope = body.envelope && typeof body.envelope === "object"
        ? body.envelope : body;
      const manifest = envelope.manifest;
      const structural = core.verifyAuditManifest(manifest,
        { sheet: body.sheet, audit: body.audit, commitments: body.commitments });
      const signature = signing.verifyManifestSignature(manifest,
        envelope.signature, envelope.publicKey, core.canonicalJson);
      const fingerprintMatches = !envelope.publicKeyFingerprint ||
        envelope.publicKeyFingerprint === signature.publicKeyFingerprint;
      return res.status(200).json(core.sanitizeForPublic({
        ok: structural.ok && signature.ok && fingerprintMatches,
        structural, signature: { ok: signature.ok, detail: signature.detail },
        publicKeyFingerprint: signature.publicKeyFingerprint,
        fingerprintMatches,
        note: "Signature plus manifest hash prove integrity under the supplied key. Signer identity needs the fingerprint pinned elsewhere." }));
    }
    return res.status(400).json({ ok: false, error: "Action must be sign or verify." });
  } catch (e) {
    return res.status(400).json({ ok: false, error: "Audit manifest request could not be completed." });
  }
};
