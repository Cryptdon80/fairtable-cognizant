/*
 * FairTable client side signed audit manifest verification.
 *
 * The signature is checked here, in the reader browser, with WebCrypto
 * Ed25519. Nothing is uploaded for this check, so a pasted manifest can be
 * verified offline and a hostile server cannot talk the page into a pass.
 * The server route at api/audit-manifest remains as a cross check.
 *
 * What a pass means, stated plainly:
 * - The manifest contents match the manifest hash inside it.
 * - The Ed25519 signature verifies over the canonical manifest payload
 *   under the public key carried in the envelope.
 * - The recomputed public key fingerprint matches the stated fingerprint
 *   and, when the reader supplies one, the pinned fingerprint.
 * A pass does not prove who the signer is. Signer identity still needs the
 * fingerprint pinned through a channel the reader already trusts. An
 * ephemeral prototype key is labelled and its fingerprint changes when the
 * server instance restarts.
 *
 * Fail closed: no WebCrypto, no Ed25519 support, a malformed envelope, a
 * substituted key type or a fingerprint mismatch all return ok false with
 * the reason named. Structural checks alone are never reported as a
 * verified signature.
 */
(function (root, factory) {
  var core = null;
  if (typeof module !== "undefined" && module.exports) {
    core = require("./core.js");
    module.exports = factory(core);
  }
  if (root && root.FairTableCore) {
    root.FairTableVerifyManifest = factory(root.FairTableCore);
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (core) {
  "use strict";

  function subtleOf(options) {
    if (options && options.subtle) return options.subtle;
    if (typeof crypto !== "undefined" && crypto.subtle) return crypto.subtle;
    return null;
  }
  function bytesToHex(buffer) {
    return Array.from(new Uint8Array(buffer)).map(function (byte) {
      return ("00" + byte.toString(16)).slice(-2);
    }).join("");
  }

  async function verifySignedManifestClient(envelopeInput, options) {
    options = options || {};
    var checks = [];
    function add(name, ok, detail) {
      checks.push({ name: name, ok: ok === true, detail: detail });
    }
    var parsed = core.parseSignedManifestEnvelope(envelopeInput);
    parsed.checks.forEach(function (check) { checks.push(check); });
    if (!parsed.ok) {
      return { ok: false, status: "malformed", checks: checks,
        publicKeyFingerprint: null,
        detail: "Envelope refused before any signature check. Fix the named fields and verify again." };
    }
    var envelope = parsed.envelope;

    var structural = core.verifyAuditManifest(envelope.manifest,
      options.context || {});
    structural.checks.forEach(function (check) { checks.push(check); });

    var subtle = subtleOf(options);
    if (!subtle || typeof subtle.importKey !== "function" ||
        typeof subtle.verify !== "function" ||
        typeof subtle.digest !== "function") {
      add("Browser signature check", false,
        "WebCrypto is not available here, so the Ed25519 signature was not verified. Structural checks alone are not a verified signature.");
      return { ok: false, status: "unsupported", checks: checks,
        publicKeyFingerprint: null,
        detail: "This browser cannot verify Ed25519 through WebCrypto. Use the server cross check, and treat the result as server reported, not independently verified." };
    }

    var der = new Uint8Array(envelope.publicKeyDerBytes);
    var fingerprint = null;
    try {
      fingerprint = bytesToHex(await subtle.digest("SHA-256", der));
    } catch (e) {
      fingerprint = null;
    }
    add("Public key fingerprint recomputed", !!fingerprint,
      "SHA-256 of the public key bytes, recomputed in this browser.");
    if (envelope.publicKeyFingerprint) {
      add("Stated fingerprint matches recomputed",
        fingerprint === envelope.publicKeyFingerprint,
        "The fingerprint stated in the envelope matches the key actually carried in it. A mismatch means the envelope was edited or assembled from parts.");
    }
    var pinnedRaw = options.pinnedFingerprint;
    if (pinnedRaw !== undefined && pinnedRaw !== null &&
        String(pinnedRaw).trim() !== "") {
      var pinned = core.normalizeFingerprint(pinnedRaw);
      add("Pinned fingerprint", !!pinned && fingerprint === pinned,
        pinned
          ? "Recomputed fingerprint matches the fingerprint you pinned through a trusted channel. This is the check that ties the signature to a signer."
          : "Pinned fingerprint is not 64 hex characters, so it cannot match anything. Paste the full fingerprint.");
    } else {
      add("Pinned fingerprint", true,
        "No fingerprint pinned for this check, so this pass proves integrity under the carried key only, not signer identity. Pin the fingerprint through a trusted channel to close that gap.");
    }

    var signatureOk = false;
    var signatureDetail = "";
    try {
      var key = await subtle.importKey("spki", der, { name: "Ed25519" },
        false, ["verify"]);
      var payload = new TextEncoder().encode(
        core.signedManifestPayload(envelope.manifest));
      signatureOk = await subtle.verify({ name: "Ed25519" }, key,
        new Uint8Array(envelope.signatureBytes), payload);
      signatureDetail = signatureOk
        ? "Ed25519 signature verifies in this browser over the canonical manifest payload. Editing any bound field after signing breaks this check."
        : "Ed25519 signature does not verify in this browser. The manifest, signature or public key was changed after signing, or they never belonged together.";
    } catch (e) {
      signatureOk = false;
      signatureDetail = "This browser refused the Ed25519 key or signature through WebCrypto, so the signature was not verified. Older browsers without Ed25519 support land here. Nothing is claimed as verified.";
      add("Browser signature check", false, signatureDetail);
      return { ok: false, status: "unsupported", checks: checks,
        publicKeyFingerprint: fingerprint, detail: signatureDetail };
    }
    add("Browser signature check", signatureOk, signatureDetail);
    if (envelope.keySource === "ephemeral-prototype") {
      add("Key source", true,
        "Signed with an ephemeral prototype key. Its fingerprint changes when the server instance restarts, so pin a configured key before relying on signer identity.");
    }
    var ok = checks.every(function (check) { return check.ok; });
    return { ok: ok, status: ok ? "verified-in-browser" : "failed",
      checks: checks, publicKeyFingerprint: fingerprint,
      keySource: envelope.keySource,
      detail: ok
        ? "Signed manifest verified in this browser. No server was asked and nothing was uploaded for this check."
        : "Signed manifest failed verification in this browser. The failing check above names why." };
  }

  return { verifySignedManifestClient: verifySignedManifestClient };
});
