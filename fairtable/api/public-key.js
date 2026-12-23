"use strict";
const signing = require("./_audit-signing.js");
/* Public key and JWKS for the audit manifest signing key.
   GET api/public-key returns the PEM, fingerprint, kid and JWKS together.
   GET api/public-key?format=jwks returns only the JWKS document, and
   vercel.json rewrites /.well-known/jwks.json to that form.
   The kid is the SHA-256 fingerprint of the SPKI public key, so pinning
   the fingerprint and selecting the JWKS key are the same act.
   Without FAIRTABLE_AUDIT_PRIVATE_KEY the key is ephemeral per server
   instance: the fingerprint changes on restart and another instance may
   answer with a different key, so the response is no-store and labelled.
   With a configured key the response may be cached for five minutes.
   Publishing a public key proves nothing about signer identity by
   itself. Pin the fingerprint through a channel you already trust. */
module.exports = async (req, res) => {
  if (req.method !== "GET") {
    res.setHeader("Cache-Control", "no-store");
    return res.status(405).json({ ok: false, error: "GET only." });
  }
  const info = signing.publicKeyInfo();
  const ephemeral = info.keySource === "ephemeral-prototype";
  res.setHeader("Cache-Control",
    ephemeral ? "no-store" : "public, max-age=300");
  res.setHeader("Access-Control-Allow-Origin", "*");
  const url = String(req.url || "");
  if (/[?&]format=jwks(?:&|$)/.test(url)) {
    res.setHeader("Content-Type", "application/jwk-set+json; charset=utf-8");
    return res.status(200).json({ keys: [info.jwk] });
  }
  return res.status(200).json({
    ok: true,
    kind: "fairtable-public-key-v1",
    algorithm: info.algorithm,
    kid: info.kid,
    publicKey: info.publicKey,
    publicKeyFingerprint: info.publicKeyFingerprint,
    keySource: info.keySource,
    jwks: { keys: [info.jwk] },
    jwksUrl: ".well-known/jwks.json",
    verifyPage: "verify.html#public-key",
    note: ephemeral
      ? "Ephemeral prototype key for this server instance. The fingerprint changes when the instance restarts, and another instance may hold a different key. Configure FAIRTABLE_AUDIT_PRIVATE_KEY and pin its fingerprint through a trusted channel before relying on signer identity."
      : "Configured audit key. Pin the public key fingerprint, which is also the JWKS kid, through a channel you already trust before relying on signer identity."
  });
};
