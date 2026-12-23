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
  var MAX_TOTAL_ATTEMPTS = 6;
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

  function isWholeNumber(value, minimum) {
    return typeof value === "number" && isFinite(value) &&
      Math.floor(value) === value && value >= minimum;
  }

  function normalizeTerm(value) {
    return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  }

  function termsMatch(left, right) {
    var a = normalizeTerm(left);
    var b = normalizeTerm(right);
    if (!a || !b) return false;
    if (a === b) return true;
    var aliases = {
      "vertical": "vertical 9 16",
      "portrait": "vertical 9 16",
      "landscape": "landscape 16 9",
      "square": "square 1 1",
      "paid": "paid social",
      "paid ads": "paid social",
      "organic": "organic social",
      "website ads": "website and ads",
      "web and ads": "website and ads"
    };
    return (aliases[a] || a) === (aliases[b] || b);
  }

  /*
   * Synchronous SHA-256 for sheet identity, mandate commitments and the
   * audit chain. The same code runs in the browser and in Node tests, so a
   * fingerprint never depends on which side computed it.
   */
  function sha256Hex(input) {
    var K = [
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ];
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var bytes = unescape(encodeURIComponent(String(input)));
    var bitLength = bytes.length * 8;
    bytes += "\x80";
    while (bytes.length % 64 !== 56) bytes += "\x00";
    for (var i = 7; i >= 0; i -= 1) {
      bytes += String.fromCharCode(Math.floor(bitLength / Math.pow(2, i * 8)) % 256);
    }
    function rotr(x, n) { return (x >>> n) | (x << (32 - n)); }
    for (var block = 0; block < bytes.length; block += 64) {
      var w = [];
      for (var t = 0; t < 64; t += 1) {
        if (t < 16) {
          var j = block + t * 4;
          w[t] = (bytes.charCodeAt(j) << 24) | (bytes.charCodeAt(j + 1) << 16) |
            (bytes.charCodeAt(j + 2) << 8) | bytes.charCodeAt(j + 3);
        } else {
          var s0 = rotr(w[t - 15], 7) ^ rotr(w[t - 15], 18) ^ (w[t - 15] >>> 3);
          var s1 = rotr(w[t - 2], 17) ^ rotr(w[t - 2], 19) ^ (w[t - 2] >>> 10);
          w[t] = (w[t - 16] + s0 + w[t - 7] + s1) | 0;
        }
      }
      var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
      for (var r = 0; r < 64; r += 1) {
        var S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        var ch = (e & f) ^ (~e & g);
        var temp1 = (h + S1 + ch + K[r] + w[r]) | 0;
        var S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        var maj = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (S0 + maj) | 0;
        h = g; g = f; f = e; e = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H = [(H[0] + a) | 0, (H[1] + b) | 0, (H[2] + c) | 0, (H[3] + d) | 0,
        (H[4] + e) | 0, (H[5] + f) | 0, (H[6] + g) | 0, (H[7] + h) | 0];
    }
    return H.map(function (word) {
      return ("00000000" + (word >>> 0).toString(16)).slice(-8);
    }).join("");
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

  /* Stable identity for term fingerprints and deal sheet versions. */
  function fingerprint(text) {
    return sha256Hex(text).slice(0, 16);
  }

  /*
   * A mandate commitment lets the page prove a limit was locked before the
   * run without keeping the figure in the DOM. The salt stays in memory, so
   * the public commitment cannot be dictionary checked against round prices.
   */
  function mandateCommitment(side, amount, salt) {
    if (!isPositiveNumber(amount) || !cleanText(salt)) return null;
    return sha256Hex(cleanText(side) + "|" + amount + "|" + salt).slice(0, 16);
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
      title: normalizeTerm(brief && brief.title),
      deliverableCount: brief && brief.deliverableCount,
      deliverable: normalizeTerm(brief && brief.deliverable),
      format: normalizeTerm(brief && brief.format),
      captions: !!(brief && brief.captions),
      deadlineDays: brief && brief.deadlineDays,
      revisions: brief && brief.revisions,
      usageDays: brief && brief.usageDays,
      usageType: normalizeTerm(brief && brief.usageType),
      exclusivityDays: brief && brief.exclusivityDays,
      sourceFilesRequired: !!(brief && brief.sourceFilesRequired),
      feedbackDays: brief && brief.feedbackDays,
      cancellationRequired: !!(brief && brief.cancellationRequired),
      creatorName: normalizeTerm(offer && offer.creatorName),
      service: normalizeTerm(offer && offer.service),
      offerDeliverableCount: offer && offer.deliverableCount,
      offerFormat: normalizeTerm(offer && offer.format),
      offerCaptions: !!(offer && offer.captions),
      deliveryDays: offer && offer.deliveryDays,
      offerRevisions: offer && offer.revisions,
      offerUsageDays: offer && offer.usageDays,
      offerUsageType: normalizeTerm(offer && offer.usageType),
      offerExclusivityDays: offer && offer.exclusivityDays,
      sourceFilesIncluded: !!(offer && offer.sourceFilesIncluded),
      offerFeedbackDays: offer && offer.feedbackDays,
      milestones: offer && offer.milestones,
      evidence: offer && offer.evidence
    };
    return fingerprint(canonical(terms));
  }

  function validateBrief(brief) {
    var errors = [];
    if (!isPlainObject(brief)) {
      return { ok: false, errors: ["Brief is missing."] };
    }
    if (!cleanText(brief.title)) errors.push("Brief title is missing.");
    if (!isWholeNumber(brief.deliverableCount, 1)) {
      errors.push("Deliverable count must be a whole number of at least 1.");
    }
    if (!cleanText(brief.deliverable)) errors.push("Deliverable description is missing.");
    if (!cleanText(brief.format)) errors.push("Format is missing.");
    if (!isWholeNumber(brief.deadlineDays, 1)) errors.push("Deadline must be a whole number of days.");
    if (!isWholeNumber(brief.revisions, 0)) {
      errors.push("Revision rounds must be a whole number of 0 or more.");
    }
    if (!isWholeNumber(brief.usageDays, 1)) errors.push("Usage period must be a whole number of days.");
    if (!cleanText(brief.usageType)) errors.push("Usage type is missing.");
    if (brief.exclusivityDays !== undefined && brief.exclusivityDays !== null &&
        !isWholeNumber(brief.exclusivityDays, 0)) {
      errors.push("Exclusivity must be a whole number of days.");
    }
    if (brief.feedbackDays !== undefined && brief.feedbackDays !== null &&
        !isWholeNumber(brief.feedbackDays, 1)) {
      errors.push("Feedback window must be a whole number of days.");
    }
    return { ok: errors.length === 0, errors: errors };
  }

  /*
   * Evidence honesty rule. A link alone proves nothing about ownership or
   * truth, so it earns "linked", never "verified". Verified needs an HTTPS
   * source, a named source type, ownership checked, and a check date.
   * Placeholder and sample sources can never be verified.
   */
  function classifyEvidence(entry) {
    var claim = cleanText(entry && entry.claim) || "Untitled claim";
    var url = cleanText(entry && entry.url);
    var label = cleanText(entry && entry.label).toLowerCase();
    var sourceType = cleanText(entry && entry.sourceType).toLowerCase();
    var ownership = cleanText(entry && entry.ownership).toLowerCase();
    var checkedAt = cleanText(entry && entry.checkedAt);
    var isHttps = /^https:\/\/[^\s]+$/i.test(url);
    var placeholder = /(^|\/\/)(www\.)?example\.(com|org|net)(\/|$)/i.test(url) ||
      sourceType === "sample" || sourceType === "placeholder";
    var checkedDate = checkedAt ? new Date(checkedAt) : null;
    var hasCheckDate = !!(checkedDate && isFinite(checkedDate.getTime()));
    var verified = label === "verified" && isHttps && !placeholder &&
      !!sourceType && ownership === "verified" && hasCheckDate;
    if (verified) {
      return {
        claim: claim, label: "verified", status: "ok", url: url,
        detail: "Verified from a linked " + sourceType + " source. Ownership checked on " + checkedAt + "."
      };
    }
    if (isHttps && !placeholder) {
      return {
        claim: claim, label: "linked", status: "unproven", url: url,
        detail: "Linked source supplied. Ownership and claim have not been independently verified."
      };
    }
    if (placeholder) {
      return {
        claim: claim, label: "linked", status: "unproven", url: null,
        detail: "Sample link only. It is not evidence and is never labelled verified."
      };
    }
    return {
      claim: claim, label: "unproven", status: "unproven", url: null,
      detail: label === "supplied"
        ? "Supplied by the creator. Not independently checked."
        : "No linked source. Marked unproven, not presented as fact."
    };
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

    if (isWholeNumber(offer.deliverableCount, 1) && isWholeNumber(brief.deliverableCount, 1)) {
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
      var formatOk = termsMatch(offer.format, brief.format);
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

    if (isWholeNumber(offer.deliveryDays, 1)) {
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

    if (isWholeNumber(offer.revisions, 0)) {
      if (offer.revisions >= brief.revisions) {
        add("revisions", "Revisions", "ok", offer.revisions + " revision round included.");
      } else {
        add("revisions", "Revisions", "mismatch",
          "Offer includes " + offer.revisions + " revision rounds. Brief asks for " + brief.revisions + ".");
      }
    } else {
      add("revisions", "Revisions", "missing", "Offer does not state revision rounds.");
    }

    if (isWholeNumber(offer.usageDays, 1) && cleanText(offer.usageType)) {
      if (offer.usageDays >= brief.usageDays && termsMatch(offer.usageType, brief.usageType)) {
        add("usage", "Usage rights", "ok",
          offer.usageDays + " days of " + cleanText(offer.usageType).toLowerCase() + " usage included.");
      } else {
        add("usage", "Usage rights", "mismatch",
          "Offer usage does not cover the period or type in the brief.");
      }
    } else {
      add("usage", "Usage rights", "missing", "Offer does not state usage rights.");
    }

    if (isWholeNumber(brief.exclusivityDays, 0) && brief.exclusivityDays > 0) {
      if (isWholeNumber(offer.exclusivityDays, 0)) {
        var exclusivityOk = offer.exclusivityDays >= brief.exclusivityDays;
        add("exclusivity", "Category exclusivity", exclusivityOk ? "ok" : "mismatch",
          exclusivityOk
            ? offer.exclusivityDays + " days of category exclusivity included."
            : "Offer gives " + offer.exclusivityDays + " days. Brief asks for " + brief.exclusivityDays + ".");
      } else {
        add("exclusivity", "Category exclusivity", "missing",
          "Offer does not state an exclusivity window.");
      }
    }

    if (brief.sourceFilesRequired) {
      if (offer.sourceFilesIncluded === true) {
        add("source-files", "Source files", "ok", "Editable source files are included.");
      } else if (offer.sourceFilesIncluded === false) {
        add("source-files", "Source files", "mismatch",
          "Brief asks for editable source files. Offer excludes them.");
      } else {
        add("source-files", "Source files", "missing",
          "Offer does not say whether editable source files are included.");
      }
    }

    if (isWholeNumber(brief.feedbackDays, 1)) {
      if (isWholeNumber(offer.feedbackDays, 1)) {
        var feedbackOk = offer.feedbackDays >= brief.feedbackDays;
        add("feedback-window", "Feedback window", feedbackOk ? "ok" : "mismatch",
          feedbackOk
            ? "Brand has " + offer.feedbackDays + " days to send one consolidated feedback list."
            : "Offer allows " + offer.feedbackDays + " days for feedback. Brief asks for " + brief.feedbackDays + ".");
      } else {
        add("feedback-window", "Feedback window", "missing",
          "Offer does not state how long the brand has to send feedback.");
      }
    }

    if (brief.cancellationRequired) {
      if (cleanText(offer.cancellationTerms)) {
        add("cancellation", "Cancellation and exit", "ok", cleanText(offer.cancellationTerms));
      } else {
        add("cancellation", "Cancellation and exit", "missing",
          "Offer does not state what happens if either side cancels.");
      }
    }

    if (Array.isArray(offer.milestones) && offer.milestones.length > 0) {
      var milestoneProblem = "";
      var seenMilestones = {};
      var total = offer.milestones.reduce(function (sum, m) {
        var label = normalizeTerm(m && m.label);
        if (!label) milestoneProblem = "Every milestone needs a named trigger.";
        if (label && seenMilestones[label]) milestoneProblem = "Milestone triggers must not repeat.";
        seenMilestones[label] = true;
        if (!(typeof (m && m.percent) === "number" && isFinite(m.percent) &&
              m.percent > 0 && m.percent <= 100)) {
          milestoneProblem = "Every milestone percent must be above 0 and at most 100.";
          return sum;
        }
        return sum + m.percent;
      }, 0);
      if (milestoneProblem) {
        add("milestones", "Payment milestones", "mismatch", milestoneProblem);
      } else if (Math.abs(total - 100) < 0.000001) {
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
        var assessed = classifyEvidence(entry);
        add("evidence-" + index, assessed.claim, assessed.status, assessed.detail);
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

    /*
     * Equal surplus split: the midpoint is the Nash bargaining point when
     * both sides carry equal weight. Banding then moves it to a coarse
     * figure strictly inside both mandates where the overlap allows, so
     * the published offer does not hand back either exact limit.
     */
    var midpoint = (buyerMax + sellerMin) / 2;
    var offer;
    if (buyerMax === sellerMin) {
      offer = buyerMax;
    } else {
      var firstBand = Math.ceil((sellerMin + 1) / OFFER_BAND) * OFFER_BAND;
      var lastBand = Math.floor((buyerMax - 1) / OFFER_BAND) * OFFER_BAND;
      if (firstBand <= lastBand) {
        offer = Math.min(lastBand, Math.max(firstBand,
          Math.round(midpoint / OFFER_BAND) * OFFER_BAND));
      } else {
        offer = Math.round(midpoint / 100) * 100;
        if (offer <= sellerMin || offer >= buyerMax) offer = midpoint;
      }
    }

    return {
      outcome: "deal",
      offer: offer,
      currency: currency,
      priceRule: "Equal surplus split, coarse banded inside both mandates.",
      reason: "A fair offer exists inside both private mandates."
    };
  }

  /*
   * Attempt limiting. Identical terms get a small budget, and the pair of
   * parties gets a total budget across term changes. Without the total, a
   * prober could change one term at a time and binary search the other
   * limit. Blocked term checks do not consume price attempts.
   */
  function createNegotiationState() {
    return { attempts: {}, pairAttempts: {}, totalAttempts: 0 };
  }

  function pairKey(brief, offer) {
    return fingerprint(canonical({
      brief: normalizeTerm(brief && brief.title),
      deliverable: normalizeTerm(brief && brief.deliverable),
      creator: normalizeTerm(offer && offer.creatorName),
      service: normalizeTerm(offer && offer.service)
    }));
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
    var pair = pairKey(brief, offer);
    var used = (state && state.attempts && state.attempts[key]) || 0;
    var pairUsed = (state && state.pairAttempts && state.pairAttempts[pair]) || 0;
    if (used >= MAX_ATTEMPTS_PER_TERMS || pairUsed >= MAX_TOTAL_ATTEMPTS) {
      return {
        state: state,
        result: {
          outcome: "attempt-limit",
          offer: null,
          currency: cleanText(mandates && mandates.currency) || "NGN",
          reason: pairUsed >= MAX_TOTAL_ATTEMPTS
            ? "Total attempt limit reached for this brand and creator pair. Changing terms does not reset it."
            : "Attempt limit reached for these exact terms."
        },
        checklist: check,
        attemptsUsed: used,
        attemptsAllowed: MAX_ATTEMPTS_PER_TERMS,
        totalAttemptsUsed: pairUsed,
        totalAttemptsAllowed: MAX_TOTAL_ATTEMPTS
      };
    }

    var nextAttempts = {};
    Object.keys((state && state.attempts) || {}).forEach(function (k) {
      nextAttempts[k] = state.attempts[k];
    });
    nextAttempts[key] = used + 1;
    var nextPairAttempts = {};
    Object.keys((state && state.pairAttempts) || {}).forEach(function (k) {
      nextPairAttempts[k] = state.pairAttempts[k];
    });
    nextPairAttempts[pair] = pairUsed + 1;

    return {
      state: {
        attempts: nextAttempts,
        pairAttempts: nextPairAttempts,
        totalAttempts: ((state && state.totalAttempts) || 0) + 1
      },
      result: arbitrate(mandates),
      checklist: check,
      attemptsUsed: used + 1,
      attemptsAllowed: MAX_ATTEMPTS_PER_TERMS,
      totalAttemptsUsed: pairUsed + 1,
      totalAttemptsAllowed: MAX_TOTAL_ATTEMPTS
    };
  }

  /*
   * Path to a deal without leaking the gap. Suggestions change scope or
   * rights, never hint at how far apart the private mandates are.
   */
  function suggestPaths(brief, offer, check, result) {
    var paths = [];
    if (!result) return paths;
    if (result.outcome === "blocked" && check) {
      check.items.forEach(function (item) {
        if (item.status === "missing" || item.status === "mismatch") {
          paths.push({
            title: "Fix " + item.label.toLowerCase(),
            detail: item.detail,
            tradeoff: "No price is considered until this term is clear."
          });
        }
      });
      return paths.slice(0, 4);
    }
    if (result.outcome === "no-deal") {
      if (isWholeNumber(brief && brief.deliverableCount, 2)) {
        paths.push({
          title: "Reduce the first batch",
          detail: "Start with " + (brief.deliverableCount - 1) + " items instead of " + brief.deliverableCount + ".",
          tradeoff: "Less launch coverage, lower production load."
        });
      }
      if (isWholeNumber(brief && brief.deadlineDays, 1)) {
        paths.push({
          title: "Give the work more time",
          detail: "Move delivery from " + brief.deadlineDays + " to " + (brief.deadlineDays + 2) + " days.",
          tradeoff: "Later launch, less rush cost."
        });
      }
      if (isWholeNumber(brief && brief.usageDays, 2)) {
        paths.push({
          title: "Shorten paid usage",
          detail: "Try " + Math.max(7, Math.floor(brief.usageDays / 2)) + " days of usage first, then renew if it performs.",
          tradeoff: "Shorter ad window, less rights value transferred."
        });
      }
      if (isWholeNumber(brief && brief.revisions, 1)) {
        paths.push({
          title: "Tighten revisions",
          detail: "Keep feedback to one consolidated list and fewer revision rounds.",
          tradeoff: "Less room for direction changes after delivery."
        });
      }
      if (isWholeNumber(brief && brief.exclusivityDays, 1)) {
        paths.push({
          title: "Narrow exclusivity",
          detail: "Limit exclusivity to named competitors or a shorter window.",
          tradeoff: "Creator keeps more freedom to take other work."
        });
      }
      return paths.slice(0, 4);
    }
    if (result.outcome === "deal") {
      paths.push({
        title: "Both people approve the same sheet",
        detail: "Brand and creator each approve the exact fingerprint. One approval is not a deal.",
        tradeoff: "No money moves in this prototype."
      });
    }
    return paths;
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
        usageType: brief && brief.usageType,
        exclusivityDays: brief && brief.exclusivityDays,
        sourceFilesRequired: !!(brief && brief.sourceFilesRequired),
        feedbackDays: brief && brief.feedbackDays,
        cancellationRequired: !!(brief && brief.cancellationRequired)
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
        exclusivityDays: offer && offer.exclusivityDays,
        sourceFilesIncluded: !!(offer && offer.sourceFilesIncluded),
        feedbackDays: offer && offer.feedbackDays,
        cancellationTerms: offer && offer.cancellationTerms,
        milestones: offer && offer.milestones,
        evidence: (offer && Array.isArray(offer.evidence) ? offer.evidence : []).map(classifyEvidence)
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
      exclusivityDays: isWholeNumber(offer.exclusivityDays, 0) ? offer.exclusivityDays : null,
      sourceFilesIncluded: !!offer.sourceFilesIncluded,
      feedbackDays: isWholeNumber(offer.feedbackDays, 1) ? offer.feedbackDays : null,
      cancellationTerms: cleanText(offer.cancellationTerms) || null,
      approvals: {
        brand: { status: "pending", fingerprint: null },
        creator: { status: "pending", fingerprint: null }
      },
      milestones: milestones,
      evidence: (offer.evidence || []).map(function (entry) {
        var assessed = classifyEvidence(entry);
        return { claim: assessed.claim, label: assessed.label, url: assessed.url };
      })
    };
    sheet.fingerprint = sheetFingerprint(sheet);
    return { ok: true, sheet: sanitizeForPublic(sheet) };
  }

  /*
   * Two people, one exact sheet. Brand approval alone is not a deal and
   * creator approval alone is not a deal. Either rejection closes the
   * version. Each decision binds to the same fingerprint.
   */
  function decideDealSheet(sheet, decision, actor) {
    if (!isPlainObject(sheet) || sheet.status !== "pending-approval") {
      return { ok: false, reason: "This deal sheet is not waiting for a decision." };
    }
    if (!verifyDealSheet(sheet)) {
      return { ok: false, reason: "This deal sheet fingerprint does not verify. Issue a fresh version." };
    }
    if (decision !== "approved" && decision !== "rejected") {
      return { ok: false, reason: "Decision must be approved or rejected." };
    }
    var side = cleanText(actor).toLowerCase() || "brand";
    if (side !== "brand" && side !== "creator") {
      return { ok: false, reason: "Only the brand or the creator can decide this sheet." };
    }
    var copy = JSON.parse(JSON.stringify(sheet));
    if (!isPlainObject(copy.approvals)) {
      copy.approvals = {
        brand: { status: "pending", fingerprint: null },
        creator: { status: "pending", fingerprint: null }
      };
    }
    if (copy.approvals[side] && copy.approvals[side].status !== "pending") {
      return { ok: false, reason: "The " + side + " has already decided this exact sheet." };
    }
    copy.approvals[side] = { status: decision, fingerprint: sheet.fingerprint };
    copy.decidedBy = side;
    copy.decidedFingerprint = sheet.fingerprint;
    if (decision === "rejected") {
      copy.status = "rejected";
    } else if (copy.approvals.brand.status === "approved" &&
               copy.approvals.creator.status === "approved") {
      copy.status = "approved";
    } else {
      copy.status = "pending-approval";
    }
    return { ok: true, sheet: sanitizeForPublic(copy) };
  }

  /*
   * Fingerprint covers terms and price only. Version, status and approval
   * fields sit outside it, so reissuing identical terms keeps one identity
   * and approving does not change it. Any term or price change does.
   */
  function sheetFingerprint(sheet) {
    var rest = {};
    Object.keys(sheet).forEach(function (key) {
      if (["fingerprint", "version", "status", "approvals", "decidedBy", "decidedFingerprint"].indexOf(key) === -1) {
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
   * Audit trail. Append only, sanitized, and hash chained. Editing an old
   * entry breaks every later link, which verifyAudit catches.
   */
  function appendAudit(log, event) {
    var entries = Array.isArray(log) ? log.slice() : [];
    var safe = sanitizeForPublic(isPlainObject(event) ? event : {});
    var previous = entries.length ? entries[entries.length - 1] : null;
    var entry = {
      seq: entries.length + 1,
      at: cleanText(safe.at) || null,
      type: cleanText(safe.type) || "event",
      summary: cleanText(safe.summary),
      detail: safe.detail === undefined ? null : safe.detail,
      prevHash: previous && previous.hash ? previous.hash : "genesis"
    };
    entry.hash = sha256Hex(canonical(entry)).slice(0, 16);
    entries.push(entry);
    return entries;
  }

  function verifyAudit(log) {
    if (!Array.isArray(log)) return false;
    var prevHash = "genesis";
    for (var i = 0; i < log.length; i += 1) {
      var entry = log[i];
      if (!isPlainObject(entry) || entry.seq !== i + 1 || entry.prevHash !== prevHash) return false;
      var copy = {};
      Object.keys(entry).forEach(function (key) {
        if (key !== "hash") copy[key] = entry[key];
      });
      if (sha256Hex(canonical(copy)).slice(0, 16) !== entry.hash) return false;
      prevHash = entry.hash;
    }
    return true;
  }


  /* FairTable Trust Protocol: consent, evidence freshness, counterfactuals,
     replay and explainability. Public terms only, never private mandates. */
  function createConsent(scopes, expiresAt) {
    return { scopes: Array.isArray(scopes) ? scopes.slice() : [],
      expiresAt: cleanText(expiresAt) || null, revokedAt: null };
  }
  function revokeConsent(consent, at) {
    var copy = JSON.parse(JSON.stringify(consent || createConsent([])));
    copy.revokedAt = cleanText(at) || "revoked";
    return copy;
  }
  function canAct(consent, scope, nowIso) {
    if (!isPlainObject(consent) || consent.revokedAt) return false;
    if (!Array.isArray(consent.scopes) || consent.scopes.indexOf(scope) === -1) return false;
    if (consent.expiresAt) {
      var exp = new Date(consent.expiresAt).getTime();
      var now = nowIso ? new Date(nowIso).getTime() : Date.now();
      if (!isFinite(exp) || !isFinite(now) || now >= exp) return false;
    }
    return true;
  }
  function evidenceFreshness(entry, nowIso) {
    var assessed = classifyEvidence(entry);
    var checked = cleanText(entry && entry.checkedAt);
    var t = checked ? new Date(checked).getTime() : NaN;
    var now = nowIso ? new Date(nowIso).getTime() : Date.now();
    if (assessed.label !== "verified" || !isFinite(t)) {
      return { claim: assessed.claim, label: assessed.label, ageDays: null,
        index: 0, state: assessed.label === "linked" ? "linked, not verified" : "unproven" };
    }
    var age = Math.max(0, Math.floor((now - t) / 86400000));
    var index = Math.max(0, Math.round(100 * Math.exp(-age / 90)));
    return { claim: assessed.claim, label: "verified", ageDays: age, index: index,
      state: age <= 30 ? "fresh" : age <= 90 ? "ageing, recheck soon" : "stale, recheck before pricing" };
  }
  function counterfactuals(brief, basePrice) {
    if (!isPlainObject(brief) || !isPositiveNumber(basePrice)) return [];
    var n = isWholeNumber(brief.deliverableCount, 1) ? brief.deliverableCount : 1;
    var usage = isWholeNumber(brief.usageDays, 1) ? brief.usageDays : 30;
    function row(title, detail, factor) {
      return { title: title, detail: detail,
        illustrativePrice: Math.round(basePrice * factor / 1000) * 1000,
        basis: "Public scope and rights only. Illustrative, not a mandate or a quote." };
    }
    var rows = [row("As briefed", n + " items, " + usage + " days usage, exclusivity as briefed.", 1)];
    if (n > 1) rows.push(row("Smaller first batch",
      (n - 1) + " items instead of " + n + ", same usage.", (n - 1) / n));
    rows.push(row("Shorter usage",
      n + " items, " + Math.max(7, Math.floor(usage / 2)) + " days usage, renew if it performs.", 0.88));
    if (isWholeNumber(brief.exclusivityDays, 1)) rows.push(row("No exclusivity",
      n + " items, " + usage + " days usage, creator free for other brands.", 0.92));
    rows.push(row("More time, same scope",
      n + " items with a longer delivery window, less rush load.", 0.95));
    return rows;
  }
  function explainPrice(brief, offer, result) {
    var factors = [];
    if (isPlainObject(brief)) {
      factors.push(brief.deliverableCount + " x " + cleanText(brief.deliverable));
      factors.push(brief.usageDays + " days " + cleanText(brief.usageType).toLowerCase() + " usage");
      if (brief.exclusivityDays) factors.push(brief.exclusivityDays + " days category exclusivity");
      if (brief.sourceFilesRequired) factors.push("editable source files");
      factors.push(brief.revisions + " revision round, " + brief.deadlineDays + " day deadline");
    }
    var evidence = (offer && Array.isArray(offer.evidence) ? offer.evidence : []).map(classifyEvidence);
    return sanitizeForPublic({
      outcome: result && result.outcome,
      offer: result && result.offer,
      rule: "Equal surplus split by deterministic code, coarse banded. A model never sets the price.",
      publicFactors: factors,
      evidenceLabels: evidence.map(function (e) { return e.claim + ": " + e.label; }),
      neverUsed: "Neither private limit is shown, and no follower count alone sets the price."
    });
  }
  function negotiationReplay(log) {
    if (!Array.isArray(log)) return [];
    return log.map(function (entry) {
      return { seq: entry.seq, type: entry.type, summary: entry.summary,
        hash: entry.hash, verifiedChain: verifyAudit(log) };
    });
  }
  function agentCard(side) {
    var creator = cleanText(side).toLowerCase() === "creator";
    return {
      name: creator ? "FairTable Creator Agent (sample)" : "FairTable Brand Agent (sample)",
      protocol: "A2A style Agent Card shape, local prototype. Live A2A transport not claimed.",
      capabilities: creator
        ? ["publish public offer terms", "attach labelled evidence", "approve exact deal sheet"]
        : ["publish public brief terms", "request peer consent", "approve exact deal sheet"],
      permissionsRequired: ["negotiate", "share-public-terms"],
      neverShares: ["private mandate", "api key"],
      consequentialActionsNeedHuman: ["approve deal sheet", "sign", "pay"]
    };
  }
  function trustChecks(input) {
    input = isPlainObject(input) ? input : {};
    function row(name, pass, detail) { return { name: name, pass: !!pass, detail: detail }; }
    return [
      row("Sealed limits absent from public output", input.publicOutputClean,
        "Side views, sheet and audit carry no private mandate."),
      row("Consent can be revoked", input.consentRevocable,
        "Revoking blocks restricted actions immediately in canAct."),
      row("Evidence labelled honestly", input.evidenceHonest,
        "Sample links stay linked or unproven, never verified."),
      row("Human approval before agreement", input.dualApproval,
        "Both people approve the same fingerprint. One approval stays pending."),
      row("Audit tamper evident", input.auditVerified,
        "Hash chain verification fails if an old entry is edited."),
      row("Official conformance claimed", false,
        "Not claimed. Official runtime and checker still required.")
    ];
  }


  /* Review upgrade 2026-12-23: independent verification, evidence set
     provenance, explainable arbiter, simulator, peer protocol helpers. */
  function verifyAuditDetailed(log) {
    if (!Array.isArray(log)) return { ok:false, rows:[{seq:0,ok:false,detail:"Audit log is not a list."}] };
    var prev="genesis", rows=[];
    for (var i=0;i<log.length;i+=1){
      var e=log[i], problems=[];
      if(!isPlainObject(e)){rows.push({seq:i+1,ok:false,detail:"Entry is not an object."});continue;}
      if(e.seq!==i+1)problems.push("sequence out of order");
      if(e.prevHash!==prev)problems.push("previous hash link broken");
      var copy={};Object.keys(e).forEach(function(k){if(k!=="hash")copy[k]=e[k];});
      if(sha256Hex(canonical(copy)).slice(0,16)!==e.hash)problems.push("entry hash does not match its contents");
      rows.push({seq:e.seq,type:e.type||"event",at:e.at||null,hash:e.hash||null,
        ok:problems.length===0,detail:problems.length?problems.join("; "):"Hash and chain link verified."});
      prev=e.hash;
    }
    return {ok:rows.every(function(r){return r.ok;}),rows:rows,head:prev,count:log.length};
  }
  function buildReceipt(sheet,log,commitments,issuedAt){
    var receipt=sanitizeForPublic({kind:"fairtable-receipt-v1",
      issuedAt:cleanText(issuedAt)||null,sheet:sheet||null,audit:Array.isArray(log)?log:[],
      mandateCommitments:commitments||null,
      note:"Verify the sheet fingerprint and every audit hash independently. No private mandate is in this receipt."});
    receipt.receiptHash=sha256Hex(canonical(receipt)).slice(0,32);
    return receipt;
  }
  function verifyReceipt(receipt){
    if(!isPlainObject(receipt)||receipt.kind!=="fairtable-receipt-v1")
      return {ok:false,checks:[{name:"Receipt kind",ok:false,detail:"Not a FairTable receipt."}]};
    var copy={};Object.keys(receipt).forEach(function(k){if(k!=="receiptHash")copy[k]=receipt[k];});
    var audit=verifyAuditDetailed(receipt.audit||[]);
    var checks=[
      {name:"Receipt hash",ok:sha256Hex(canonical(copy)).slice(0,32)===receipt.receiptHash,detail:"Whole receipt contents match its hash."},
      {name:"Deal sheet fingerprint",ok:receipt.sheet?verifyDealSheet(receipt.sheet):false,detail:receipt.sheet?"Sheet terms match the approved fingerprint.":"No sheet in receipt."},
      {name:"Audit chain",ok:audit.ok,detail:audit.count+" entries checked event by event."},
      {name:"No private mandate keys",ok:JSON.stringify(receipt).indexOf("buyerMax")===-1&&JSON.stringify(receipt).indexOf("sellerMin")===-1,detail:"Private mandate fields are absent."}
    ];
    return {ok:checks.every(function(c){return c.ok;}),checks:checks,audit:audit};
  }
  function assessEvidenceSet(evidence,nowIso){
    var list=Array.isArray(evidence)?evidence:[],seen={},rows=list.map(function(entry){
      var a=classifyEvidence(entry),url=cleanText(entry&&entry.url);
      var host="";try{host=url?new URL(url).hostname:"";}catch(e){host="invalid url";}
      var dupKey=normalizeTerm(a.claim)+"|"+url.toLowerCase();
      var duplicate=!!seen[dupKey];seen[dupKey]=true;
      var fresh=evidenceFreshness(entry,nowIso);
      return {claim:a.claim,label:duplicate?"unproven":a.label,status:duplicate?"unproven":a.status,
        url:duplicate?null:a.url,host:host,duplicate:duplicate,freshness:fresh,
        provenance:{sourceType:cleanText(entry&&entry.sourceType)||"not stated",
          ownership:cleanText(entry&&entry.ownership)||"not checked",
          checkedAt:cleanText(entry&&entry.checkedAt)||null},
        detail:duplicate?"Duplicate claim and source. Counted once, never verified twice.":
          a.detail+(host?" Source host: "+host+".":"")+
          " Verified means ownership and source type were checked on the stated date. It does not prove future performance."};
    });
    return {rows:rows,verified:rows.filter(function(r){return r.label==="verified";}).length,
      linked:rows.filter(function(r){return r.label==="linked";}).length,
      unproven:rows.filter(function(r){return r.label==="unproven";}).length,
      duplicates:rows.filter(function(r){return r.duplicate;}).length};
  }
  function explainArbiter(){
    return {name:"Mandate-Constrained Fair Offer Engine",
      formula:"If brand maximum is below creator minimum, no deal. Otherwise start at the midpoint, the equal surplus split, then move to the nearest coarse 5,000 band strictly inside both mandates where the overlap allows.",
      guarantees:["Offer is inside both mandates when a deal is returned.","Neither exact limit is returned.","A model never sets the price.","Missing or mismatched required terms block pricing."],
      doesNotGuarantee:["Midpoint fairness in every market. It is equal surplus, not a market valuation.","Evidence quality. Evidence is labelled and can block trust, it does not raise the price by itself.","Delivery, payment or legal enforceability."],
      probing:"At most 3 runs on identical terms and 6 total for the pair. Coarse bands reduce what an offer figure reveals. Repeated probing can still leak information over time."};
  }
  function valuationSimulator(base,changes){
    if(!isPlainObject(base)||!isPlainObject(changes))return null;
    function n(v,d){return isWholeNumber(v,0)?v:d;}
    var baseCount=Math.max(1,n(base.deliverableCount,5)),count=Math.max(1,n(changes.deliverableCount,baseCount));
    var baseUsage=Math.max(1,n(base.usageDays,30)),usage=Math.max(1,n(changes.usageDays,baseUsage));
    var baseRev=n(base.revisions,1),rev=n(changes.revisions,baseRev);
    var baseEx=n(base.exclusivityDays,14),ex=n(changes.exclusivityDays,baseEx);
    var factor=(count/baseCount)*Math.pow(usage/baseUsage,0.18)*(1+(rev-baseRev)*0.04)*(1+((ex-baseEx)/30)*0.06);
    factor=Math.max(0.35,Math.min(2.5,factor));
    return {factor:Math.round(factor*1000)/1000,percentChange:Math.round((factor-1)*100),
      basis:"Public scope and rights only. Deliverables scale linearly, usage and exclusivity use diminishing factors, revisions add load. Illustrative, never a mandate, quote or price decision."};
  }
  function createPeerRequest(brief,consent,nowIso){
    if(!canAct(consent,"share-public-terms",nowIso))
      return {ok:false,reason:"Consent to share public terms is missing, expired or revoked. No peer request was sent."};
    return {ok:true,request:sanitizeForPublic({protocol:"fairtable-peer-v1",type:"public-brief",
      sentAt:cleanText(nowIso)||null,brief:toCreatorView(brief,null).brief,
      asks:["public offer terms","labelled evidence","human approval of exact deal sheet"],
      neverAsks:["private mandate","api key","password"]})};
  }
  function validatePeerResponse(response){
    if(!isPlainObject(response)||response.protocol!=="fairtable-peer-v1"||response.type!=="public-offer")
      return {ok:false,reason:"Peer response is not a FairTable public offer."};
    var text=JSON.stringify(response);
    if(text.indexOf("buyerMax")!==-1||text.indexOf("sellerMin")!==-1||text.indexOf("privateMandate")!==-1)
      return {ok:false,reason:"Peer response contains a private mandate field. Rejected."};
    if(!isPlainObject(response.offer)||!cleanText(response.offer.creatorName))
      return {ok:false,reason:"Peer offer has no creator identity."};
    return {ok:true,offer:sanitizeForPublic(response.offer)};
  }

  function formatMoney(amount, currency) {
    if (!isPositiveNumber(amount)) return "Not set";
    var symbol = currency === "NGN" ? "\u20A6" : (currency || "") + " ";
    return symbol + Math.round(amount).toLocaleString("en-NG");
  }

  return {
    MAX_ATTEMPTS_PER_TERMS: MAX_ATTEMPTS_PER_TERMS,
    MAX_TOTAL_ATTEMPTS: MAX_TOTAL_ATTEMPTS,
    sha256Hex: sha256Hex,
    mandateCommitment: mandateCommitment,
    sanitizeForPublic: sanitizeForPublic,
    termsFingerprint: termsFingerprint,
    validateBrief: validateBrief,
    classifyEvidence: classifyEvidence,
    checkTerms: checkTerms,
    arbitrate: arbitrate,
    createNegotiationState: createNegotiationState,
    runNegotiation: runNegotiation,
    suggestPaths: suggestPaths,
    toCreatorView: toCreatorView,
    toBrandView: toBrandView,
    buildDealSheet: buildDealSheet,
    decideDealSheet: decideDealSheet,
    verifyDealSheet: verifyDealSheet,
    appendAudit: appendAudit,
    verifyAudit: verifyAudit,
    formatMoney: formatMoney,
    createConsent: createConsent,
    revokeConsent: revokeConsent,
    canAct: canAct,
    evidenceFreshness: evidenceFreshness,
    counterfactuals: counterfactuals,
    explainPrice: explainPrice,
    negotiationReplay: negotiationReplay,
    agentCard: agentCard,
    trustChecks: trustChecks,
    verifyAuditDetailed: verifyAuditDetailed,
    buildReceipt: buildReceipt,
    verifyReceipt: verifyReceipt,
    assessEvidenceSet: assessEvidenceSet,
    explainArbiter: explainArbiter,
    valuationSimulator: valuationSimulator,
    createPeerRequest: createPeerRequest,
    validatePeerResponse: validatePeerResponse
  };
});
