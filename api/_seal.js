"use strict";
const crypto = require("crypto");
/* Mandate sealing. Raw figures exist only inside one server request.
   Tokens are AES-256-GCM sealed. Set FAIRTABLE_SEAL_SECRET in production
   so tokens survive across function instances. Without it an ephemeral
   per instance key is used and an old token may need re-locking. */
let ephemeral = null;
function key() {
  const secret = process.env.FAIRTABLE_SEAL_SECRET;
  if (secret) return crypto.createHash("sha256").update(secret).digest();
  if (!ephemeral) ephemeral = crypto.randomBytes(32);
  return ephemeral;
}
function seal(side, amount) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const payload = JSON.stringify({ side, amount, issuedAt: Date.now() });
  const body = Buffer.concat([cipher.update(payload, "utf8"), cipher.final()]);
  return ["ft1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), body.toString("base64url")].join(".");
}
function unseal(token, expectedSide) {
  const parts = String(token || "").split(".");
  if (parts.length !== 4 || parts[0] !== "ft1") throw new Error("bad token");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(parts[1], "base64url"));
  decipher.setAuthTag(Buffer.from(parts[2], "base64url"));
  const payload = JSON.parse(Buffer.concat([decipher.update(Buffer.from(parts[3], "base64url")), decipher.final()]).toString("utf8"));
  if (payload.side !== expectedSide || !(payload.amount > 0)) throw new Error("bad token");
  if (Date.now() - payload.issuedAt > 2 * 60 * 60 * 1000) throw new Error("token expired");
  return payload.amount;
}
function readBody(req) {
  if (req.body && typeof req.body === "object") return Promise.resolve(req.body);
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (c) => { data += c; if (data.length > 65536) reject(new Error("too large")); });
    req.on("end", () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
    req.on("error", reject);
  });
}
const hits = new Map();
function rateLimited(req) {
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "unknown").split(",")[0];
  const now = Date.now(), windowHits = (hits.get(ip) || []).filter((t) => now - t < 60000);
  windowHits.push(now); hits.set(ip, windowHits);
  return windowHits.length > 40;
}
module.exports = { seal, unseal, readBody, rateLimited };
