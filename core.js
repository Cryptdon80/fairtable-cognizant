/*
 * FairTable core logic.
 *
 * Pure functions only. No DOM, no network, no model calls.
 * The same file runs in the browser as a classic script and in Node tests.
 *
 * Privacy rule that shapes this file:
 * a private mandate (the brand maximum, the creator minimum) is an input to
 * the arbiter and to nothing else. It is never copied into a result object,
 * a deal sheet, a side view, or an audit entry. sanitizeForPublic strips
 * private keys as a second line of defence before anything is shown or logged.
 *
 * Price rule:
 * a language model never sets the price. arbitrate() is deterministic code.
 * It returns a fair offer inside both mandates, or no deal. The offer is
 * rounded to a coarse band so the exact private limit of the other side
 * cannot be read back from the offer figure alone.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.FairTableCore = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var PRIVATE_KEYS = [
    "buyerMax",
    "sellerMin",
    "privateMax",
    "privateMin",
    "maxBudget",
    "minPrice",
    "privateLimit",
    "privateMandate"
  ];

  var MAX_ATTEMPTS_PER_TERMS = 3;
  var OFFER_BAND = 5000;

  function isPlainObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function isPositiveNumber(value) {
    return typeof value === "number" && isFinite(value) && value > 0;
  }

  function cleanText(value) {
    return typeof value === "string" ? value.trim() : "";
  }

  /* Deep copy with every private mandate key removed, at any depth. */
  function sanitizeForPublic(value) {
    if (Array.isArray(value)) {
      return value.map(sanitizeForPublic);
    }
    if (isPlainObject(value)) {
      var out = {};
      Object.keys(value).forEach(function (key) {
        if (PRIVATE_KEYS.indexOf(key) !== -1) return;
        out[key] = sanitizeForPublic(value[key]);
      });
      return out;
    }
    return value;
  }

  /* Small stable hash for term fingerprints and deal sheet versions. */
  function fingerprint(text) {
    var hash = 0x811c9dc5;
    for (var i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193) >>> 0;
    }
    return ("0000000" + hash.toString(16)).slice(-8);
  }

  function canonical(value) {
    if (Array.isArray(value)) {
      return "[" + value.map(canonical).join(",") + "]";
    }
    if (isPlainObject(value)) {
      return "{" + Object.keys(value).sort().map(function (key) {
        return JSON.stringify(key) + ":" + canonical(value[key]);
      }).join(",") + "}";
    }
    return JSON.stringify(value === undefined ? null : value);
  }

  /*
   * The public terms of a deal, with price limits excluded by construction.
   * Two negotiations with the same fingerprint are the same deal being
   * re-probed, which the attempt limit below counts.
   */
  function termsFingerprint(brief, offer) {
    var terms = {
      deliverableCount: brief && brief.deliverableCount,
      format: brief && brief.format,
      captions: !!(brief && brief.captions),
      deadlineDays: brief && brief.deadlineDays,
      revisions: brief && brief.revisions,
      usageDays: brief && brief.usageDays,
      usageType: brief && brief.usageType,
      creatorName: offer && offer.creatorName,
      deliveryDays: offer && offer.deliveryDays,
      offerRevisions: offer && offer.revisions,
      offerUsageDays: offer && offer.usageDays
    };
    return fingerprint(canonical(terms));
  }

  function validateBrief(brief) {
    var errors = [];
    if (!isPlainObject(brief)) {
      return { ok: false, errors: ["Brief is missing."] };
    }
    if (!cleanText(brief.title)) errors.push("Brief title is missing.");
    if (!isPositiveNumber(brief.deliverableCount)) {
      errors.push("Deliverable count must be a positive number.");
    }
    if (!cleanText(brief.deliverable)) errors.push("Deliverable description is missing.");
    if (!cleanText(brief.format)) errors.push("Format is missing.");
    if (!isPositiveNumber(brief.deadlineDays)) errors.push("Deadline is missing.");
    if (!(typeof brief.revisions === "number" && brief.revisions >= 0)) {
      errors.push("Revision rounds are missing.");
    }
    if (!isPositiveNumber(brief.usageDays)) errors.push("Usage period is missing.");
    if (!cleanText(brief.usageType)) errors.push("Usage type is missing.");
    return { ok: errors.length === 0, errors: errors };
  }

  /*
   * Evidence and terms checklist.
   * Each row is ok, missing, mismatch, or unproven.
   * A missing required term blocks the deal. An unproven claim does not
   * block, but it is labelled and kept off the deal sheet as a fact.
   */
  function checkTerms(brief, offer) {
    var items = [];
    function add(key, label, status, detail) {
      items.push({ key: key, label: label, status: status, detail: detail });
    }

    if (!isPlainObject(offer)) {
      add("offer", "Creator offer", "missing", "No creator offer has been received.");
      return { items: items, blocked: true, blockers: ["Creator offer is missing."] };
    }

    if (isPositiveNumber(offer.deliverableCount) && isPositiveNumber(brief.deliverableCount)) {
      if (offer.deliverableCount >= brief.deliverableCount) {
        add("deliverables", "Deliverables", "ok",
          offer.deliverableCount + " of " + brief.deliverableCount + " requested items covered.");
      } else {
        add("deliverables", "Deliverables", "mismatch",
          "Offer covers " + offer.deliverableCount + " of " + brief.deliverableCount + " requested items.");
      }
    } else {
      add("deliverables", "Deliverables", "missing", "Offer does not state how many items it covers.");
    }

    if (cleanText(offer.format)) {
      var formatOk = cleanText(offer.format).toLowerCase() === cleanText(brief.format).toLowerCase();
      add("format", "Format", formatOk ? "ok" : "mismatch",
        formatOk ? "Format matches the brief." : "Offer format does not match the brief.");
    } else {
      add("format", "Format", "missing", "Offer does not state a format.");
    }

    if (brief.captions) {
      if (offer.captions === true) {
        add("captions", "Captions", "ok", "Captions are included.");
      } else if (offer.captions === false) {
        add("captions", "Captions", "mismatch", "Brief asks for captions. Offer excludes them.");
      } else {
        add("captions", "Captions", "missing", "Offer does not say whether captions are included.");
      }
    }

    if (isPositiveNumber(offer.deliveryDays)) {
      if (offer.deliveryDays <= brief.deadlineDays) {
        add("deadline", "Deadline", "ok",
          "Delivery in " + offer.deliveryDays + " days, inside the " + brief.deadlineDays + " day deadline.");
      } else {
        add("deadline", "Deadline", "mismatch",
          "Delivery in " + offer.deliveryDays + " days misses the " + brief.deadlineDays + " day deadline.");
      }
    } else {
      add("deadline", "Deadline", "missing", "Offer does not state a delivery time.");
    }

    if (typeof offer.revisions === "number" && offer.revisions >= 0) {
      if (offer.revisions >= brief.revisions) {
        add("revisions", "Revisions", "ok", offer.revisions + " revision round included.");
      } else {
        add("revisions", "Revisions", "mismatch",
          "Offer includes " + offer.revisions + " revision rounds. Brief asks for " + brief.revisions + ".");
      }
    } else {
      add("revisions", "Revisions", "missing", "Offer does not state revision rounds.");
    }

    if (isPositiveNumber(offer.usageDays) && cleanText(offer.usageType)) {
      if (offer.usageDays >= brief.usageDays &&
          cleanText(offer.usageType).toLowerCase() === cleanText(brief.usageType).toLowerCase()) {
        add("usage", "Usage rights", "ok",
          offer.usageDays + " days of " + cleanText(offer.usageType).toLowerCase() + " usage included.");
      } else {
        add("usage", "Usage rights", "mismatch",
          "Offer usage does not cover the period or type in the brief.");
      }
    } else {
      add("usage", "Usage rights", "missing", "Offer does not state usage rights.");
    }

    if (Array.isArray(offer.milestones) && offer.milestones.length > 0) {
      var total = offer.milestones.reduce(function (sum, m) {
        return sum + (isPositiveNumber(m && m.percent) ? m.percent : 0);
      }, 0);
      if (total === 100) {
        add("milestones", "Payment milestones", "ok", "Milestone split adds up to the full price.");
      } else {
        add("milestones", "Payment milestones", "mismatch",
          "Milestone split adds up to " + total + " percent, not 100.");
      }
    } else {
      add("milestones", "Payment milestones", "missing", "Offer does not state payment milestones.");
    }

    var evidence = Array.isArray(offer.evidence) ? offer.evidence : [];
    if (evidence.length === 0) {
      add("evidence", "Portfolio evidence", "unproven",
        "No portfolio evidence was supplied. Claims stay unproven.");
    } else {
      evidence.forEach(function (entry, index) {
        var claim = cleanText(entry && entry.claim) || "Claim " + (index + 1);
        var label = cleanText(entry && entry.label).toLowerCase();
        if (label === "verified" && cleanText(entry.url)) {
          add("evidence-" + index, claim, "ok", "Verified from a linked source.");
        } else if (label === "supplied") {
          add("evidence-" + index, claim, "unproven",
            "Supplied by the creator. Not independently checked.");
        } else {
          add("evidence-" + index, claim, "unproven",
            "No linked source. Marked unproven, not presented as fact.");
        }
      });
    }

    var blockers = items
      .filter(function (item) { return item.status === "missing" || item.status === "mismatch"; })
      .map(function (item) { return item.label + ": " + item.detail; });

    return { items: items, blocked: blockers.length > 0, blockers: blockers };
  }

  /*
   * Deterministic arbiter. This is the only place price is decided.
   * Inputs stay private. The result carries the outcome and, when a deal
   * exists, one offer figure inside both mandates. It never carries either
   * private limit, in success or in failure.
   */
  function arbitrate(input) {
    var buyerMax = input && input.buyerMax;
    var sellerMin = input && input.sellerMin;
    var currency = cleanText(input && input.currency) || "NGN";

    if (!isPositiveNumber(buyerMax) || !isPositiveNumber(sellerMin)) {
      return {
        outcome: "invalid",
        offer: null,
        currency: currency,
        reason: "Both private mandates must be set before the arbiter can run."
      };
    }

    if (buyerMax < sellerMin) {
      return {
        outcome: "no-deal",
        offer: null,
        currency: currency,
        reason: "The private mandates do not overlap. No deal is available on these terms."
      };
    }

    var midpoint = (buyerMax + sellerMin) / 2;
    var banded = Math.round(midpoint / OFFER_BAND) * OFFER_BAND;
    var offer = Math.min(buyerMax, Math.max(sellerMin, banded));

    return {
      outcome: "deal",
      offer: offer,
      currency: currency,
      reason: "A fair offer exists inside both private mandates."
    };
  }

  /*
   * Attempt limiting. Repeated runs on identical terms can be used to probe
   * for the other side limit, so identical terms get a small fixed budget.
   * State is a plain object the caller keeps. Returns a new state.
   */
  function createNegotiationState() {
    return { attempts: {} };
  }

  function runNegotiation(state, brief, offer, mandates) {
    var check = checkTerms(brief, offer);
    if (check.blocked) {
      return {
        state: state,
        result: {
          outcome: "blocked",
          offer: null,
          currency: cleanText(mandates && mandates.currency) || "NGN",
          reason: "Required terms are missing or do not match. Fix the checklist before negotiating.",
          blockers: check.blockers
        },
        checklist: check
      };
    }

    var key = termsFingerprint(brief, offer);
    var used = (state && state.attempts && state.attempts[key]) || 0;
    if (used >= MAX_ATTEMPTS_PER_TERMS) {
      return {
        state: state,
        result: {
          outcome: "attempt-limit",
          offer: null,
          currency: cleanText(mandates && mandates.currency) || "NGN",
          reason: "Attempt limit reached for these exact terms. Change a term to run again."
        },
        checklist: check
      };
    }

    var nextAttempts = {};
    Object.keys((state && state.attempts) || {}).forEach(function (k) {
      nextAttempts[k] = state.attempts[k];
    });
    nextAttempts[key] = used + 1;

    return {
      state: { attempts: nextAttempts },
      result: arbitrate(mandates),
      checklist: check,
      attemptsUsed: used + 1,
      attemptsAllowed: MAX_ATTEMPTS_PER_TERMS
    };
  }

  /* What the creator side may see. The brand maximum is not in here. */
  function toCreatorView(brief, result) {
    return sanitizeForPublic({
      brief: {
        title: brief && brief.title,
        deliverableCount: brief && brief.deliverableCount,
        deliverable: brief && brief.deliverable,
        format: brief && brief.format,
        captions: !!(brief && brief.captions),
        deadlineDays: brief && brief.deadlineDays,
        revisions: brief && brief.revisions,
        usageDays: brief && brief.usageDays,
        usageType: brief && brief.usageType
      },
      outcome: result && result.outcome,
      offer: result && result.offer,
      currency: result && result.currency
    });
  }

  /* What the brand side may see. The creator minimum is not in here. */
  function toBrandView(offer, result) {
    return sanitizeForPublic({
      creator: {
        name: offer && offer.creatorName,
        service: offer && offer.service,
        deliverableCount: offer && offer.deliverableCount,
        format: offer && offer.format,
        captions: offer && offer.captions,
        deliveryDays: offer && offer.deliveryDays,
        revisions: offer && offer.revisions,
        usageDays: offer && offer.usageDays,
        usageType: offer && offer.usageType,
        milestones: offer && offer.milestones,
        evidence: offer && offer.evidence
      },
      outcome: result && result.outcome,
      offer: result && result.offer,
      currency: result && result.currency
    });
  }

  /*
   * Deal sheet. Built only from a deal outcome and a clear checklist.
   * Version and fingerprint bind human approval to this exact sheet.
   * Any term change produces a different fingerprint and needs fresh approval.
   */
  function buildDealSheet(brief, offer, result, version) {
    var check = checkTerms(brief, offer);
    if (!result || result.outcome !== "deal" || !isPositiveNumber(result.offer)) {
      return { ok: false, reason: "No fair offer exists, so no deal sheet can be issued.", blockers: check.blockers };
    }
    if (check.blocked) {
      return { ok: false, reason: "Required terms are missing or do not match.", blockers: check.blockers };
    }

    var milestones = offer.milestones.map(function (m) {
      return {
        label: cleanText(m.label) || "Milestone",
        percent: m.percent,
        amount: Math.round(result.offer * m.percent / 100)
      };
    });
    /* Keep the split honest to the last unit after rounding. */
    var allocated = milestones.reduce(function (sum, m) { return sum + m.amount; }, 0);
    if (milestones.length > 0) {
      milestones[milestones.length - 1].amount += result.offer - allocated;
    }

    var sheet = {
      version: isPositiveNumber(version) ? version : 1,
      status: "pending-approval",
      currency: result.currency,
      price: result.offer,
      brandBrief: cleanText(brief.title),
      creatorName: cleanText(offer.creatorName),
      deliverables: brief.deliverableCount + " x " + cleanText(brief.deliverable),
      format: cleanText(brief.format),
      captions: !!brief.captions,
      deadlineDays: brief.deadlineDays,
      deliveryDays: offer.deliveryDays,
      revisions: offer.revisions,
      usageDays: offer.usageDays,
      usageType: cleanText(offer.usageType),
      milestones: milestones,
      evidence: (offer.evidence || []).map(function (entry) {
        var verified = cleanText(entry.label).toLowerCase() === "verified" && !!cleanText(entry.url);
        return {
          claim: cleanText(entry.claim),
          label: verified ? "verified" : "unproven",
          url: verified ? cleanText(entry.url) : null
        };
      })
    };
    sheet.fingerprint = sheetFingerprint(sheet);
    return { ok: true, sheet: sanitizeForPublic(sheet) };
  }

  function decideDealSheet(sheet, decision, actor) {
    if (!isPlainObject(sheet) || sheet.status !== "pending-approval") {
      return { ok: false, reason: "This deal sheet is not waiting for a decision." };
    }
    if (decision !== "approved" && decision !== "rejected") {
      return { ok: false, reason: "Decision must be approved or rejected." };
    }
    var copy = JSON.parse(JSON.stringify(sheet));
    copy.status = decision;
    copy.decidedBy = cleanText(actor) || "brand";
    copy.decidedFingerprint = sheet.fingerprint;
    return { ok: true, sheet: sanitizeForPublic(copy) };
  }

  /*
   * Fingerprint covers the terms and price only. Status and decision fields
   * sit outside it, so approving a sheet does not change its fingerprint,
   * while changing any term or the price does.
   */
  function sheetFingerprint(sheet) {
    var rest = {};
    Object.keys(sheet).forEach(function (key) {
      if (["fingerprint", "status", "decidedBy", "decidedFingerprint"].indexOf(key) === -1) {
        rest[key] = sheet[key];
      }
    });
    return fingerprint(canonical(rest));
  }

  /* True only when the sheet still matches the fingerprint that was approved. */
  function verifyDealSheet(sheet) {
    if (!isPlainObject(sheet) || !cleanText(sheet.fingerprint)) return false;
    return sheetFingerprint(sheet) === sheet.fingerprint;
  }

  /*
   * Audit trail. Append only, returns a new array, and every entry is
   * sanitized so a private mandate can never land in the log by accident.
   */
  function appendAudit(log, event) {
    var entries = Array.isArray(log) ? log.slice() : [];
    var safe = sanitizeForPublic(isPlainObject(event) ? event : {});
    entries.push({
      seq: entries.length + 1,
      type: cleanText(safe.type) || "event",
      summary: cleanText(safe.summary),
      detail: safe.detail === undefined ? null : safe.detail
    });
    return entries;
  }

  function formatMoney(amount, currency) {
    if (!isPositiveNumber(amount)) return "Not set";
    var symbol = currency === "NGN" ? "\u20A6" : (currency || "") + " ";
    return symbol + Math.round(amount).toLocaleString("en-NG");
  }

  return {
    MAX_ATTEMPTS_PER_TERMS: MAX_ATTEMPTS_PER_TERMS,
    sanitizeForPublic: sanitizeForPublic,
    termsFingerprint: termsFingerprint,
    validateBrief: validateBrief,
    checkTerms: checkTerms,
    arbitrate: arbitrate,
    createNegotiationState: createNegotiationState,
    runNegotiation: runNegotiation,
    toCreatorView: toCreatorView,
    toBrandView: toBrandView,
    buildDealSheet: buildDealSheet,
    decideDealSheet: decideDealSheet,
    verifyDealSheet: verifyDealSheet,
    appendAudit: appendAudit,
    formatMoney: formatMoney
  };
});
