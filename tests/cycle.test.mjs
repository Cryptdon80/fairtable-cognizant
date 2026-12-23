import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const S = require("../super.js");
test("blind midpoint proposes overlap middle and reveals neither limit", () => {
  const r = S.blindMidpoint({ brandCeiling: 1500, creatorFloor: 1100, brandOffer: 900, creatorAsk: 1600 });
  assert.equal(r.status, "proposal"); assert.equal(r.proposal, 1300);
  assert.equal(r.brandMovesUpBy, 400); assert.equal(r.creatorMovesDownBy, 300);
  assert.equal(r.limitsRevealed, false);
  assert.doesNotMatch(JSON.stringify(r), /1500|1100/);
});
test("blind midpoint no overlap is clean no deal with coarse band only", () => {
  const r = S.blindMidpoint({ brandCeiling: 1000, creatorFloor: 1400 });
  assert.equal(r.status, "no-deal"); assert.equal(r.proposal, null); assert.equal(r.gapBand, "far apart");
  assert.doesNotMatch(JSON.stringify(r), /1000|1400/);
  assert.equal(S.blindMidpoint({ brandCeiling: 0, creatorFloor: 5 }).status, "invalid");
});
test("rights pricer itemises rights and shows 15 percent fee cost", () => {
  const r = S.rightsPricer({ baseFee: 1200, usageMonths: 3, exclusivityDays: 30, revisions: 2, whitelisting: true });
  assert.equal(r.status, "priced");
  assert.deepEqual(r.lines.map((l) => l.id), ["base", "usage", "exclusivity", "revisions", "whitelisting"]);
  assert.equal(r.total, 1200 + 288 + 144 + 60 + 300);
  assert.equal(r.creatorNetAt15PctFee, Math.round(r.total * 85) / 100);
  assert.match(r.note, /charges nothing in this demo/);
});
test("cycle surfaces wired, menu arrow, no em dash", () => {
  const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
  assert.match(html, /id="cycle-tools"/); assert.match(html, /Blind midpoint/); assert.match(html, /cycle-card sleek-tilt/);
  assert.match(html, /href="index\.html#cycle-tools"/); assert.doesNotMatch(html, /\u2014/);
});
