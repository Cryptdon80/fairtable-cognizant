/* FairTable super build tools, 2026-12-23.
   Three deterministic tools that sit beside the mandate engine, dual
   approval and audit trail. They change none of those. Sample data included.
   Identity check, payment and escrow are on the roadmap. */
(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) module.exports = factory();
  else root.FairSuper = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  function num(v) { var n = Number(v); return isFinite(n) ? n : NaN; }
  function round2(n) { return Math.round(n * 100) / 100; }

  /* 1. Counterparty gate and quote integrity.
     Winners in agent commerce refuse first and log the refusal: an
     unverified counterparty is turned away even when cheapest, and a
     quote that rises after it was offered is dropped, not haggled over.
     This gate returns proceed or refuse with named reasons, plus a
     refusal record shaped for the audit trail. The badge value here is
     a sample input. Identity verification is on the roadmap. */
  function counterpartyGate(input) {
    input = input || {};
    var badge = String(input.badge || "unknown").toLowerCase();
    var quotes = (Array.isArray(input.quotes) ? input.quotes : []).map(num).filter(function (q) { return isFinite(q) && q > 0; });
    var tolerancePct = isFinite(num(input.tolerancePct)) ? Math.max(0, num(input.tolerancePct)) : 0;
    var reasons = [];
    if (badge !== "verified") {
      reasons.push("Counterparty badge is " + badge + ", not verified. Cheapest does not override the badge check.");
    }
    if (!quotes.length) reasons.push("No quote on record, so there is nothing safe to accept.");
    var first = quotes[0], last = quotes[quotes.length - 1];
    var raisePct = quotes.length > 1 ? ((last - first) / first) * 100 : 0;
    if (quotes.length > 1 && raisePct > tolerancePct) {
      reasons.push("Quote rose " + raisePct.toFixed(1) + "% after it was offered, above the " + tolerancePct + "% tolerance. The raised quote is dropped, not renegotiated.");
    }
    var verdict = reasons.length ? "refuse" : "proceed";
    return {
      verdict: verdict,
      reasons: reasons.length ? reasons : ["Badge verified and the quote held steady. The mandate engine may run."],
      firstQuote: first || null,
      lastQuote: last || null,
      raisePct: round2(raisePct),
      refusalRecord: verdict === "refuse" ? {
        type: "counterparty_refusal",
        badge: badge,
        quotes: quotes.slice(),
        reasons: reasons.slice(),
        note: "Refusals are logged, not hidden. Sample badge input, identity verification on the roadmap."
      } : null
    };
  }

  /* 2. Exact terms approval guard.
     An approval is a signature over exact terms inside a time window.
     Change one figure, or let the window close, and the approval is
     worthless. This checks fingerprint equality and the window. The
     demo fingerprint below is a small non cryptographic hash for the
     sample sheet. The real sheet fingerprint comes from core.js. */
  function demoFingerprint(text) {
    var s = String(text == null ? "" : text);
    var h1 = 0xdeadbeef, h2 = 0x41c6ce57;
    for (var i = 0; i < s.length; i++) {
      var ch = s.charCodeAt(i);
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return "demo-" + (h2 >>> 0).toString(16).padStart(8, "0") + (h1 >>> 0).toString(16).padStart(8, "0");
  }

  function approvalGuard(input) {
    input = input || {};
    var approved = String(input.approvedFingerprint || "");
    var current = String(input.currentFingerprint || "");
    var approvedAt = num(input.approvedAt), expiresAt = num(input.expiresAt), now = num(input.now);
    var reasons = [];
    if (!approved || !current) reasons.push("Missing fingerprint, so the approval cannot be checked.");
    else if (approved !== current) reasons.push("Terms changed after approval. The fingerprint no longer matches, so the old approval does not carry over. Both humans must approve the new sheet.");
    if (!isFinite(approvedAt) || !isFinite(expiresAt) || !isFinite(now)) reasons.push("Missing approval window times.");
    else if (now < approvedAt) reasons.push("Approval window has not opened yet.");
    else if (now > expiresAt) reasons.push("Approval window closed. A fresh dual approval is needed, even if nothing changed.");
    return {
      valid: reasons.length === 0,
      status: reasons.length === 0 ? "valid" : "invalid",
      reasons: reasons.length ? reasons : ["Exact terms match the approved fingerprint and the window is open."],
      secondsLeft: isFinite(expiresAt) && isFinite(now) ? Math.max(0, Math.floor(expiresAt - now)) : null
    };
  }

  /* 3. Coalition brief pool.
     Several small brands pool one creator fee. Each sets a private cap
     and approves separately. Shares are pro rata by cap, never above a
     cap, rounded to cents and summing exactly to the target. If the
     approved caps cannot cover the target, the shortfall is stated.
     Nobody is silently charged more to close a gap. */
  function coalitionPool(input) {
    input = input || {};
    var target = round2(num(input.target));
    var members = (Array.isArray(input.members) ? input.members : []).map(function (m, i) {
      return {
        name: String((m && m.name) || ("Member " + (i + 1))).slice(0, 40),
        cap: round2(num(m && m.cap)),
        approved: !!(m && m.approved)
      };
    }).filter(function (m) { return isFinite(m.cap) && m.cap > 0; });
    if (!isFinite(target) || target <= 0 || !members.length) {
      return { status: "invalid", target: isFinite(target) ? target : null, shares: [], shortfall: null,
        reasons: ["Set a positive target and at least one member cap."] };
    }
    var approved = members.filter(function (m) { return m.approved; });
    var approvedCap = round2(approved.reduce(function (s, m) { return s + m.cap; }, 0));
    var waiting = members.filter(function (m) { return !m.approved; }).map(function (m) { return m.name; });
    if (approvedCap < target) {
      return {
        status: waiting.length ? "awaiting_approvals" : "shortfall",
        target: target, approvedCap: approvedCap, shortfall: round2(target - approvedCap),
        shares: approved.map(function (m) { return { name: m.name, cap: m.cap, share: null }; }),
        waiting: waiting,
        reasons: ["Approved caps cover " + approvedCap + " of " + target + ". Shortfall " + round2(target - approvedCap) + " is stated, not spread onto members past their caps."]
      };
    }
    /* Water filling: pro rata by cap, capped, repeat for the rest. */
    var remaining = target, pool = approved.slice(), shareByName = {};
    while (pool.length && remaining > 0.004) {
      var capSum = pool.reduce(function (s, m) { return s + m.cap; }, 0);
      var capped = pool.filter(function (m) { return remaining * (m.cap / capSum) >= m.cap - 0.004; });
      if (!capped.length) {
        pool.forEach(function (m) { shareByName[m.name] = round2(remaining * (m.cap / capSum)); });
        remaining = 0;
      } else {
        capped.forEach(function (m) { shareByName[m.name] = m.cap; remaining = round2(remaining - m.cap); });
        pool = pool.filter(function (m) { return capped.indexOf(m) === -1; });
      }
    }
    var shares = approved.map(function (m) { return { name: m.name, cap: m.cap, share: shareByName[m.name] || 0 }; });
    /* Fix cent rounding on the largest share so the sum is exact. */
    var sum = round2(shares.reduce(function (s, x) { return s + x.share; }, 0));
    var drift = round2(target - sum);
    if (drift !== 0 && shares.length) {
      var big = shares.reduce(function (a, b) { return b.share > a.share ? b : a; }, shares[0]);
      if (big.share + drift <= big.cap + 0.001 && big.share + drift >= 0) big.share = round2(big.share + drift);
      sum = round2(shares.reduce(function (s, x) { return s + x.share; }, 0));
    }
    return {
      status: "funded", target: target, approvedCap: approvedCap, shortfall: 0,
      shares: shares, totalShares: sum, waiting: waiting,
      reasons: ["Approved caps cover the target. Shares are pro rata by cap, none above its cap, and sum to the target exactly." +
        (waiting.length ? " Still waiting on: " + waiting.join(", ") + "." : "")]
    };
  }


  /* 4. Blind midpoint.
     Marketplaces make both sides haggle in public and take a cut of
     the pain. Here each side seals one limit. If the limits overlap,
     the arbiter proposes the middle of the overlap and neither limit
     is shown. If they do not overlap, the answer is no deal plus a
     coarse gap band, still with neither limit shown. The proposal is
     a number both humans still approve on the exact deal sheet. */
  function blindMidpoint(input) {
    input = input || {};
    var ceiling = num(input.brandCeiling), floor = num(input.creatorFloor);
    var offer = num(input.brandOffer), ask = num(input.creatorAsk);
    if (!isFinite(ceiling) || !isFinite(floor) || ceiling <= 0 || floor <= 0) {
      return { status: "invalid", proposal: null, note: "Both sealed limits must be positive numbers. Nothing was revealed." };
    }
    if (floor > ceiling) {
      var gapPct = ((floor - ceiling) / ceiling) * 100;
      var band = gapPct <= 10 ? "close" : gapPct <= 30 ? "wide" : "far apart";
      return { status: "no-deal", proposal: null, gapBand: band,
        note: "No overlap. The sealed limits are " + band + ". Neither limit is shown. Change scope, usage or timing, or walk away clean.",
        limitsRevealed: false };
    }
    var proposal = round2((floor + ceiling) / 2);
    var out = { status: "proposal", proposal: proposal, limitsRevealed: false,
      overlapWidthPct: round2(((ceiling - floor) / proposal) * 100),
      note: "Proposal is the middle of the sealed overlap. Neither limit is shown. Both humans still approve the exact sheet before anything binds." };
    if (isFinite(offer) && offer > 0) out.brandMovesUpBy = round2(Math.max(0, proposal - offer));
    if (isFinite(ask) && ask > 0) out.creatorMovesDownBy = round2(Math.max(0, ask - proposal));
    return out;
  }

  /* 5. Rights pricer.
     Usage, exclusivity, revisions and whitelisting are where creator
     deals quietly leak money. This prices each right as its own line
     so the sheet shows what the brand is buying. Rates below are
     sample starting points both sides can edit, not market truth.
     The fee comparison uses the published 15 percent creator payout
     fee reported for Collabstr in December 2026 comparisons. */
  function rightsPricer(input) {
    input = input || {};
    var base = num(input.baseFee);
    if (!isFinite(base) || base <= 0) return { status: "invalid", lines: [], total: null, note: "Base fee must be a positive number." };
    var usageMonths = Math.max(0, Math.min(24, num(input.usageMonths) || 0));
    var exclusivityDays = Math.max(0, Math.min(365, num(input.exclusivityDays) || 0));
    var revisions = Math.max(0, Math.min(10, Math.floor(num(input.revisions) || 0)));
    var lines = [{ id: "base", label: "Base creator fee", amount: round2(base) }];
    if (usageMonths > 0) lines.push({ id: "usage", label: "Paid usage, " + usageMonths + " month" + (usageMonths === 1 ? "" : "s") + " at a sample 8 percent of base per month", amount: round2(base * 0.08 * usageMonths) });
    if (exclusivityDays > 0) lines.push({ id: "exclusivity", label: "Category exclusivity, " + exclusivityDays + " days at a sample 0.4 percent of base per day", amount: round2(base * 0.004 * exclusivityDays) });
    if (revisions > 1) lines.push({ id: "revisions", label: "Extra revisions beyond the first, " + (revisions - 1) + " at a sample 5 percent of base each", amount: round2(base * 0.05 * (revisions - 1)) });
    if (input.whitelisting) lines.push({ id: "whitelisting", label: "Whitelisting or spark ads access, sample 25 percent of base", amount: round2(base * 0.25) });
    var total = round2(lines.reduce(function (a, l) { return a + l.amount; }, 0));
    return { status: "priced", lines: lines, total: total,
      creatorNetAtZeroPlatformFee: total,
      creatorNetAt15PctFee: round2(total * 0.85),
      feeDifference: round2(total * 0.15),
      note: "Sample rates, editable by both sides. The 15 percent line mirrors a published marketplace creator fee so the cost of the middleman is visible. FairTable itself charges nothing in this demo and moves no money." };
  }

  return { blindMidpoint: blindMidpoint, rightsPricer: rightsPricer, counterpartyGate: counterpartyGate, approvalGuard: approvalGuard, demoFingerprint: demoFingerprint, coalitionPool: coalitionPool };
});

/* Browser wiring. Guarded so Node tests can load this file. */
if (typeof document !== "undefined") {
  document.addEventListener("DOMContentLoaded", function () {
    var S = window.FairSuper; if (!S) return;
    function el(id) { return document.getElementById(id); }
    function show(id, lines) { var n = el(id); if (n) n.textContent = lines.join("\n"); }

    var gateBtn = el("super-gate-run");
    if (gateBtn) gateBtn.addEventListener("click", function () {
      var quotes = String(el("super-gate-quotes").value).split(/[,\s]+/).filter(Boolean).map(Number);
      var r = S.counterpartyGate({ badge: el("super-gate-badge").value, quotes: quotes, tolerancePct: Number(el("super-gate-tol").value) });
      show("super-gate-out", ["Verdict: " + r.verdict.toUpperCase()].concat(r.reasons).concat(
        r.refusalRecord ? ["Refusal record ready for the audit trail. Sample badge input, identity verification on the roadmap."] : []));
    });

    var guardBtn = el("super-guard-run");
    if (guardBtn) {
      var approvedTerms = el("super-guard-terms").value;
      var approvedFp = S.demoFingerprint(approvedTerms);
      var approvedAt = Math.floor(Date.now() / 1000);
      show("super-guard-approved", ["Approved sheet fingerprint: " + approvedFp, "Window: 10 minutes from page load for the reference deal."]);
      guardBtn.addEventListener("click", function () {
        var currentFp = S.demoFingerprint(el("super-guard-terms").value);
        var r = S.approvalGuard({ approvedFingerprint: approvedFp, currentFingerprint: currentFp,
          approvedAt: approvedAt, expiresAt: approvedAt + 600, now: Math.floor(Date.now() / 1000) });
        show("super-guard-out", ["Approval: " + r.status.toUpperCase(), "Current fingerprint: " + currentFp].concat(r.reasons));
      });
    }

    var poolBtn = el("super-pool-run");
    if (poolBtn) poolBtn.addEventListener("click", function () {
      var members = String(el("super-pool-members").value).split("\n").map(function (line) {
        var p = line.split(",").map(function (x) { return x.trim(); });
        return { name: p[0], cap: Number(p[1]), approved: /^(yes|y|true|approved)$/i.test(p[2] || "") };
      }).filter(function (m) { return m.name; });
      var r = S.coalitionPool({ target: Number(el("super-pool-target").value), members: members });
      var lines = ["Pool: " + r.status.replace(/_/g, " ").toUpperCase()].concat(r.reasons);
      r.shares.forEach(function (s) { lines.push(s.name + ": cap " + s.cap + ", share " + (s.share == null ? "not set until funded" : s.share)); });
      if (r.totalShares != null) lines.push("Shares sum: " + r.totalShares + " of target " + r.target + ".");
      show("super-pool-out", lines);
    });
  });
}
