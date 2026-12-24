import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../super.js");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const js = readFileSync(new URL("../super.js", import.meta.url), "utf8");

test("counterparty gate refuses unverified cheapest and logs refusal", () => {
  const r = S.counterpartyGate({ badge: "unverified", quotes: [800], tolerancePct: 0 });
  assert.equal(r.verdict, "refuse");
  assert.ok(r.refusalRecord);
  assert.match(r.reasons.join(" "), /not verified/);
});

test("counterparty gate drops a raised quote beyond tolerance", () => {
  const r = S.counterpartyGate({ badge: "verified", quotes: [900, 990], tolerancePct: 0 });
  assert.equal(r.verdict, "refuse");
  assert.equal(r.raisePct, 10);
  assert.match(r.reasons.join(" "), /dropped, not renegotiated/);
});

test("counterparty gate proceeds when verified and quote holds", () => {
  const r = S.counterpartyGate({ badge: "verified", quotes: [900, 905], tolerancePct: 1 });
  assert.equal(r.verdict, "proceed");
  assert.equal(r.refusalRecord, null);
});

test("approval guard passes exact terms inside window", () => {
  const fp = S.demoFingerprint("Price 1200. Two videos.");
  const r = S.approvalGuard({ approvedFingerprint: fp, currentFingerprint: fp, approvedAt: 100, expiresAt: 700, now: 200 });
  assert.equal(r.valid, true);
  assert.equal(r.secondsLeft, 500);
});

test("approval guard fails on a one unit term change", () => {
  const a = S.demoFingerprint("Price 1200.");
  const b = S.demoFingerprint("Price 1201.");
  assert.notEqual(a, b);
  const r = S.approvalGuard({ approvedFingerprint: a, currentFingerprint: b, approvedAt: 100, expiresAt: 700, now: 200 });
  assert.equal(r.valid, false);
  assert.match(r.reasons.join(" "), /Both humans must approve/);
});

test("approval guard fails after the window closes", () => {
  const fp = S.demoFingerprint("Price 1200.");
  const r = S.approvalGuard({ approvedFingerprint: fp, currentFingerprint: fp, approvedAt: 100, expiresAt: 700, now: 701 });
  assert.equal(r.valid, false);
  assert.match(r.reasons.join(" "), /window closed/);
});

test("coalition pool splits pro rata, capped, summing exactly", () => {
  const r = S.coalitionPool({ target: 1200, members: [
    { name: "Ada", cap: 500, approved: true },
    { name: "Bola", cap: 500, approved: true },
    { name: "Chidi", cap: 500, approved: true }
  ] });
  assert.equal(r.status, "funded");
  assert.deepEqual(r.shares.map((s) => s.share), [400, 400, 400]);
  assert.equal(r.totalShares, 1200);
});

test("coalition pool never charges past a cap and states shortfall", () => {
  const r = S.coalitionPool({ target: 1200, members: [
    { name: "Ada", cap: 500, approved: true },
    { name: "Bola", cap: 300, approved: true },
    { name: "Chidi", cap: 900, approved: false }
  ] });
  assert.equal(r.status, "awaiting_approvals");
  assert.equal(r.shortfall, 400);
  assert.deepEqual(r.waiting, ["Chidi"]);
  assert.ok(r.shares.every((s) => s.share === null));
});

test("coalition pool cent rounding still sums to target", () => {
  const r = S.coalitionPool({ target: 100, members: [
    { name: "A", cap: 100, approved: true },
    { name: "B", cap: 100, approved: true },
    { name: "C", cap: 100, approved: true }
  ] });
  assert.equal(r.status, "funded");
  assert.equal(r.totalShares, 100);
  assert.ok(r.shares.every((s) => s.share <= s.cap));
});

test("super tools wired in page and menu, honest labels, no em dash", () => {
  assert.match(html, /id="super-tools"/);
  assert.match(html, /index\.html#super-tools"><span>New tools<\/span>/);
  assert.match(html, /src="super\.js\?v=reviewfix1224"/);
  assert.match(html, /No identity check, payment or escrow runs here/);
  assert.match(html, /screenshots\/review98-5-brief-import-mobile-390\.png/);
  assert.ok(!html.includes("\u2014"), "index has no em dash");
  assert.ok(!js.includes("\u2014"), "super.js has no em dash");
});
