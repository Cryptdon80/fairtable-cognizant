"use strict";
const crypto = require("crypto");
/* Ed25519 signing for the audit manifest. Set FAIRTABLE_AUDIT_PRIVATE_KEY
   to a PKCS8 PEM, with literal newlines or escaped newlines, or to base64
   DER. Without it an ephemeral per instance key pair is generated and
   labelled as such. A signature under a supplied public key proves the
   manifest was not edited after signing. It does not prove who the signer
   is. Pin the public key fingerprint through a trusted channel. */
let ephemeralPair = null;
function configuredKey() {
  const raw = process.env.FAIRTABLE_AUDIT_PRIVATE_KEY;
  if (!raw) return null;
  const text = raw.includes("\\n") ? raw.replace(/\\n/g, "\n") : raw;
  if (text.includes("BEGIN")) return crypto.createPrivateKey(text);
  return crypto.createPrivateKey({ key: Buffer.from(text, "base64"),
    format: "der", type: "pkcs8" });
}
function keyPair() {
  const configured = configuredKey();
  if (configured) {
    return { privateKey: configured, publicKey: crypto.createPublicKey(configured),
      keySource: "configured-key" };
  }
  if (!ephemeralPair) {
    const pair = crypto.generateKeyPairSync("ed25519");
    ephemeralPair = { privateKey: pair.privateKey, publicKey: pair.publicKey,
      keySource: "ephemeral-prototype" };
  }
  return ephemeralPair;
}
function publicKeyPem(publicKey) {
  return publicKey.export({ format: "pem", type: "spki" }).toString();
}
function fingerprint(publicKey) {
  const der = publicKey.export({ format: "der", type: "spki" });
  return crypto.createHash("sha256").update(der).digest("hex");
}
function publicKeyInfo() {
  const pair = keyPair();
  const kid = fingerprint(pair.publicKey);
  const jwk = pair.publicKey.export({ format: "jwk" });
  return { algorithm: "Ed25519", kid,
    publicKey: publicKeyPem(pair.publicKey),
    publicKeyFingerprint: kid, keySource: pair.keySource,
    jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x,
      kid, use: "sig", alg: "EdDSA" } };
}
function signManifest(manifest, canonicalJson) {
  const pair = keyPair();
  const payload = "fairtable-audit-manifest-v1\n" + canonicalJson(manifest);
  const signature = crypto.sign(null, Buffer.from(payload, "utf8"), pair.privateKey);
  const info = publicKeyInfo();
  return { algorithm: "Ed25519", signature: signature.toString("base64url"),
    kid: info.kid, publicKey: info.publicKey,
    publicKeyFingerprint: info.publicKeyFingerprint,
    keySource: pair.keySource, signedPayload: payload };
}
function verifyManifestSignature(manifest, signature, publicKeyPemText, canonicalJson) {
  try {
    const publicKey = crypto.createPublicKey(String(publicKeyPemText || ""));
    const payload = "fairtable-audit-manifest-v1\n" + canonicalJson(manifest);
    const ok = crypto.verify(null, Buffer.from(payload, "utf8"), publicKey,
      Buffer.from(String(signature || ""), "base64url"));
    return { ok, publicKeyFingerprint: fingerprint(publicKey),
      detail: ok
        ? "Ed25519 signature verifies under the supplied public key. Pin its fingerprint through a trusted channel before trusting the signer."
        : "Ed25519 signature does not verify under the supplied public key." };
  } catch (e) {
    return { ok: false, publicKeyFingerprint: null,
      detail: "Public key or signature could not be parsed." };
  }
}
module.exports = { signManifest, verifyManifestSignature, publicKeyInfo };
