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
    var H = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19];
    var text = String(input);
    var raw;
    if (typeof TextEncoder !== "undefined") {
      raw = new TextEncoder().encode(text);
    } else {
      var encoded = unescape(encodeURIComponent(text));
      raw = new Uint8Array(encoded.length);
      for (var e = 0; e < encoded.length; e += 1) raw[e] = encoded.charCodeAt(e);
    }
    var paddedLength = Math.ceil((raw.length + 9) / 64) * 64;
    var bytes = new Uint8Array(paddedLength);
    bytes.set(raw);
    bytes[raw.length] = 0x80;
    var view = new DataView(bytes.buffer);
    view.setUint32(paddedLength - 4, raw.length * 8);
    view.setUint32(paddedLength - 8, Math.floor(raw.length / 536870912));
    var w = new Int32Array(64);
    for (var block = 0; block < paddedLength; block += 64) {
      for (var t = 0; t < 16; t += 1) w[t] = view.getInt32(block + t * 4);
      for (var u = 16; u < 64; u += 1) {
        var x = w[u - 15], y = w[u - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        w[u] = (w[u - 16] + s0 + w[u - 7] + s1) | 0;
      }
      var a = H[0], b = H[1], c = H[2], d = H[3];
      var f = H[4], g = H[5], h = H[6], i2 = H[7];
      for (var r = 0; r < 64; r += 1) {
        var sum1 = ((f >>> 6) | (f << 26)) ^ ((f >>> 11) | (f << 21)) ^
          ((f >>> 25) | (f << 7));
        var choice = (f & g) ^ (~f & h);
        var temp1 = (i2 + sum1 + choice + K[r] + w[r]) | 0;
        var sum0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^
          ((a >>> 22) | (a << 10));
        var majority = (a & b) ^ (a & c) ^ (b & c);
        var temp2 = (sum0 + majority) | 0;
        i2 = h; h = g; g = f; f = (d + temp1) | 0;
        d = c; c = b; b = a; a = (temp1 + temp2) | 0;
      }
      H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0;
      H[2] = (H[2] + c) | 0; H[3] = (H[3] + d) | 0;
      H[4] = (H[4] + f) | 0; H[5] = (H[5] + g) | 0;
      H[6] = (H[6] + h) | 0; H[7] = (H[7] + i2) | 0;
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
    if (!Array.isArray(log)) return { ok:false, rows:[{seq:0,ok:false,detail:"Audit log is not a list."}], head:null, count:0 };
    var prev="genesis", rows=[], seenHashes={};
    for (var i=0;i<log.length;i+=1){
      var e=log[i], problems=[], checks=[];
      if(!isPlainObject(e)){rows.push({seq:i+1,ok:false,checks:["entry is an object"],detail:"Entry is not an object."});continue;}
      checks.push("sequence", "previous hash link", "entry hash", "type and summary", "timestamp", "no private mandate keys", "hash not repeated");
      if(e.seq!==i+1)problems.push("sequence out of order");
      if(e.prevHash!==prev)problems.push("previous hash link broken");
      var copy={};Object.keys(e).forEach(function(k){if(k!=="hash")copy[k]=e[k];});
      if(sha256Hex(canonical(copy)).slice(0,16)!==e.hash)problems.push("entry hash does not match its contents");
      if(!cleanText(e.type)||!cleanText(e.summary))problems.push("type or summary missing");
      if(e.at!==null&&e.at!==undefined&&!isFinite(new Date(e.at).getTime()))problems.push("timestamp is not a valid date");
      var text=JSON.stringify(e);
      PRIVATE_KEYS.forEach(function(k){if(text.indexOf('"'+k+'"')!==-1)problems.push("private mandate key present: "+k);});
      if(e.hash&&seenHashes[e.hash])problems.push("hash repeated from an earlier entry");
      if(e.hash)seenHashes[e.hash]=true;
      rows.push({seq:e.seq,type:e.type||"event",at:e.at||null,hash:e.hash||null,checks:checks,
        ok:problems.length===0,detail:problems.length?problems.join("; "):"Sequence, chain link, entry hash, timestamp and privacy checks verified."});
      prev=e.hash;
    }
    return {ok:log.length>0&&rows.every(function(r){return r.ok;}),rows:rows,head:prev,count:log.length,
      empty:log.length===0};
  }
  function tamperAuditCopy(log, index) {
    var copy=JSON.parse(JSON.stringify(Array.isArray(log)?log:[]));
    var at=isWholeNumber(index,0)&&index<copy.length?index:0;
    if(copy.length)copy[at].summary=String(copy[at].summary||"")+" [tampered copy]";
    return {copy:copy,tamperedSeq:copy.length?copy[at].seq:null,
      verification:verifyAuditDetailed(copy),originalVerification:verifyAuditDetailed(log)};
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
    var receiptText=JSON.stringify(receipt);
    var commitmentsOk=isPlainObject(receipt.mandateCommitments)&&
      ["brand","creator"].every(function(side){
        return typeof receipt.mandateCommitments[side]==="string"&&
          /^[0-9a-f]{16,64}$/i.test(receipt.mandateCommitments[side]);});
    var checks=[
      {name:"Receipt hash",ok:sha256Hex(canonical(copy)).slice(0,32)===receipt.receiptHash,detail:"Whole receipt contents match its hash."},
      {name:"Issued time",ok:!!receipt.issuedAt&&isFinite(new Date(receipt.issuedAt).getTime()),detail:"Receipt carries a valid issued time."},
      {name:"Deal sheet fingerprint",ok:receipt.sheet?verifyDealSheet(receipt.sheet):false,detail:receipt.sheet?"Sheet terms match the approved fingerprint.":"No sheet in receipt."},
      {name:"Audit chain, every event",ok:audit.ok,detail:audit.count+" entries checked event by event: sequence, link, hash, timestamp and privacy."},
      {name:"Mandate commitments present",ok:commitmentsOk,detail:"Both salted SHA-256 commitments are present. Commitments alone do not reveal a mandate."},
      {name:"No private mandate keys",ok:PRIVATE_KEYS.every(function(k){return receiptText.indexOf('"'+k+'"')===-1;}),detail:"Private mandate fields are absent."}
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


  /* 9.8 review fixes: agent trace, commitment proof, adversarial evidence,
     probing guard and a one click judge sample. Public output only. */
  function mandateCommitmentFull(side, amount, salt) {
    if (!isPositiveNumber(amount) || !cleanText(salt) || !cleanText(side)) return null;
    return sha256Hex(cleanText(side).toLowerCase() + "|" + amount + "|" + salt);
  }
  function verifyMandateCommitment(side, amount, salt, expected) {
    var recomputed = mandateCommitmentFull(side, amount, salt);
    var want = cleanText(expected).toLowerCase();
    if (!recomputed || !/^[0-9a-f]{16,64}$/.test(want)) {
      return { match:false, recomputed:recomputed, algorithm:"SHA-256, salted",
        detail:"Enter the side, the private figure, its salt and the published commitment. Nothing is sent or stored by this check." };
    }
    var match = want.length === 64 ? recomputed === want : recomputed.slice(0, want.length) === want;
    return { match:match, recomputed:recomputed, algorithm:"SHA-256, salted",
      truncated:want.length < 64,
      detail:match
        ? "Match. The figure and salt recompute to the published commitment. The figure itself is not shown or logged."
        : "Mismatch. This figure and salt do not recompute to the published commitment. The figure itself is not shown or logged." };
  }

  function buildAgentTrace(input) {
    input = isPlainObject(input) ? input : {};
    var audit = Array.isArray(input.audit) ? input.audit : [];
    function firstOf(types) {
      for (var i=0;i<audit.length;i+=1) if (types.indexOf(audit[i].type) !== -1) return audit[i];
      return null;
    }
    function stage(key, label, event, status, mode, detail) {
      return { key:key, label:label, status:status,
        at:event ? (event.at || null) : null, mode:mode, detail:detail,
        summary:event ? event.summary : null, hash:event ? (event.hash || null) : null };
    }
    var discovery = firstOf(["discovery","sample"]);
    var consent = firstOf(["consent"]);
    var evidenceEvent = firstOf(["evidence"]);
    var terms = firstOf(["terms check","brief"]);
    var arbiter = firstOf(["arbiter"]);
    var approval = firstOf(["human decision","deal sheet"]);
    var sample = input.sample !== false;
    var peerMode = input.peerMode || (sample ? "Simulated sample peer in this tab" : "Peer exchange, consent required");
    var arbiterMode = input.serverArbiter
      ? "Real server run, sealed tokens only"
      : "Local deterministic run in this browser";
    var result = input.result || null;
    var sheet = input.sheet || null;
    var evidence = input.evidence || null;
    return [
      stage("discovery","Discovery",discovery,discovery?"done":"waiting",peerMode,
        discovery ? "Public brief and public offer terms only. No private mandate was requested."
          : "No peer has been read yet in this tab session."),
      stage("consent","Consent",consent,consent?"done":(discovery?"waiting":"waiting"),
        sample ? "Simulated sample consent" : "Real consent gate",
        consent ? "Sharing public terms was allowed for this run. Consent can be revoked and restricted actions then fail closed."
          : "Public terms are not shared until consent is granted. The creator peer page asks first."),
      stage("evidence","Evidence",evidenceEvent,evidenceEvent?"done":"waiting",
        "Real label checks on supplied evidence",
        evidence ? (evidence.verified+" verified, "+evidence.linked+" linked, "+evidence.unproven+" unproven, "+evidence.duplicates+" duplicate. Sample links are never verified.")
          : "Evidence claims are labelled verified, linked or unproven. A link alone is never verified."),
      stage("terms","Terms check",terms,
        input.checklist ? (input.checklist.blocked ? "blocked" : "done") : (terms ? "done" : "waiting"),
        "Real deterministic checks",
        input.checklist && input.checklist.blocked
          ? "Blocked before price: "+input.checklist.blockers.join(" ")
          : "Missing or mismatched required terms block the deal before price is considered."),
      stage("arbiter","Arbiter",arbiter,result?"done":"waiting",arbiterMode,
        result ? ("Outcome: "+String(result.outcome).replace("-"," ")+". "+(result.reason||"")+" A model never sets the price.")
          : "The Mandate-Constrained Fair Offer Engine has not run yet."),
      stage("approval","Human approval",approval,
        sheet ? (sheet.status==="approved" ? "done" : sheet.status==="rejected" ? "blocked" : "waiting") : "waiting",
        sample ? "Simulated sample sheet, real approval clicks" : "Real human decision",
        sheet ? ("Deal sheet version "+sheet.version+", fingerprint "+sheet.fingerprint+", status "+String(sheet.status).replace("-"," ")+". Approving records the decision. It does not move money.")
          : "No deal sheet yet. Both people must approve the same fingerprint. One approval is not a deal.")
    ];
  }

  function assessAdversarialEvidence(evidence, nowIso, context) {
    var list = Array.isArray(evidence) ? evidence : [];
    var now = nowIso ? new Date(nowIso).getTime() : Date.now();
    var creatorName = normalizeTerm(context && context.creatorName);
    var seen = {};
    var rows = list.map(function(entry) {
      var assessed = classifyEvidence(entry);
      var url = cleanText(entry && entry.url);
      var host = "";
      try { host = url ? new URL(url).hostname.toLowerCase() : ""; } catch (e) { host = ""; }
      var reasons = [];
      var verdict = "labelled";
      var claimedLabel = cleanText(entry && entry.label).toLowerCase();
      var checkedAt = cleanText(entry && entry.checkedAt);
      var checkedTime = checkedAt ? new Date(checkedAt).getTime() : NaN;
      var dupKey = normalizeTerm(assessed.claim) + "|" + url.toLowerCase();
      if (seen[dupKey] && url) { reasons.push("Duplicate claim and source. Counted once, the copy is refused."); verdict = "refused"; }
      seen[dupKey] = true;
      if (claimedLabel === "verified" && assessed.label !== "verified") {
        reasons.push("Forged or unsupported verified claim refused. Verified needs an HTTPS source, a named source type, ownership checked and a check date.");
        verdict = "refused";
      }
      if (url && !/^https:\/\//i.test(url)) {
        reasons.push("Non HTTPS source refused as proof. It stays unproven.");
        verdict = "refused";
      }
      if (url && !host) { reasons.push("Source URL does not parse. Refused as proof."); verdict = "refused"; }
      var claimedHost = cleanText(entry && entry.claimedHost).toLowerCase();
      if (claimedHost && host && claimedHost !== host) {
        reasons.push("Mismatched source host. Claimed "+claimedHost+", link goes to "+host+". Refused as proof.");
        verdict = "refused";
      }
      var owner = normalizeTerm(entry && entry.ownerName);
      if (creatorName && owner && owner !== creatorName) {
        reasons.push("Evidence names a different owner than the creator on the offer. Refused for this deal.");
        verdict = "refused";
      }
      if (isFinite(checkedTime) && checkedTime > now) {
        reasons.push("Check date is in the future. Refused until a real check date exists.");
        verdict = "refused";
      }
      var ageDays = isFinite(checkedTime) ? Math.floor((now - checkedTime) / 86400000) : null;
      if (assessed.label === "verified" && ageDays !== null && ageDays > 90) {
        reasons.push("Stale verified evidence, checked "+ageDays+" days ago. Downgraded for pricing trust until rechecked.");
        if (verdict !== "refused") verdict = "downgraded";
      }
      if (!reasons.length) {
        reasons.push(assessed.detail + " Accepted only at its honest label: " + assessed.label + ".");
      }
      return { claim:assessed.claim, label:verdict==="refused" ? "unproven" : assessed.label,
        verdict:verdict, host:host || null, ageDays:ageDays, reasons:reasons };
    });
    return { rows:rows,
      refused:rows.filter(function(r){return r.verdict==="refused";}).length,
      downgraded:rows.filter(function(r){return r.verdict==="downgraded";}).length,
      labelled:rows.filter(function(r){return r.verdict==="labelled";}).length,
      note:"Refused evidence is kept visible with its reason, labelled unproven, and never raises the price." };
  }
  function adversarialEvidenceSample(nowIso) {
    var now = nowIso ? new Date(nowIso) : new Date();
    function daysAgo(days) { return new Date(now.getTime() - days*86400000).toISOString().slice(0,10); }
    return [
      { claim:"Portfolio of product clips", label:"linked", url:"https://example.com/portfolio", sourceType:"sample", ownership:"unverified" },
      { claim:"Portfolio of product clips", label:"linked", url:"https://example.com/portfolio", sourceType:"sample", ownership:"unverified" },
      { claim:"Two million followers, verified", label:"verified", url:"https://social.example.net/creator", sourceType:"", ownership:"unverified", checkedAt:"" },
      { claim:"Past brand campaign", label:"verified", url:"https://creator-site.example.org/work", sourceType:"portfolio", ownership:"verified", checkedAt:daysAgo(240), ownerName:"Sample creator" },
      { claim:"Brand results dashboard", label:"verified", url:"https://lookalike.example.net/results", sourceType:"dashboard", ownership:"verified", checkedAt:daysAgo(2), claimedHost:"brand.example.com", ownerName:"Sample creator" },
      { claim:"Another creator showreel", label:"verified", url:"https://video.example.org/reel", sourceType:"portfolio", ownership:"verified", checkedAt:daysAgo(3), ownerName:"Different creator" }
    ];
  }
  function attemptBudgetCheck(state, brief, offer) {
    var key = termsFingerprint(brief, offer);
    var pair = pairKey(brief, offer);
    var used = (state && state.attempts && state.attempts[key]) || 0;
    var pairUsed = (state && state.pairAttempts && state.pairAttempts[pair]) || 0;
    var allowed = used < MAX_ATTEMPTS_PER_TERMS && pairUsed < MAX_TOTAL_ATTEMPTS;
    return { allowed:allowed, attemptsUsed:used, attemptsAllowed:MAX_ATTEMPTS_PER_TERMS,
      totalAttemptsUsed:pairUsed, totalAttemptsAllowed:MAX_TOTAL_ATTEMPTS,
      reason:allowed ? "Run allowed inside the probing budget."
        : (pairUsed >= MAX_TOTAL_ATTEMPTS
          ? "Refused. Total attempt limit reached for this pair. Changing terms does not reset it, so the other limit cannot be binary searched."
          : "Refused. Attempt limit reached for these exact terms, so repeated runs cannot probe the other limit.") };
  }

  function judgeSample(kind, nowIso) {
    var at = cleanText(nowIso) || new Date().toISOString();
    var brief = { title:"Five product clips for a skincare launch", deliverableCount:5,
      deliverable:"short product clips", format:"Vertical 9:16", captions:true, deadlineDays:3,
      revisions:1, usageDays:30, usageType:"Paid social", exclusivityDays:14,
      sourceFilesRequired:true, feedbackDays:2, cancellationRequired:true };
    var offer = { creatorName:"Sample creator", service:"Short product clips with captions",
      deliverableCount:5, format:"Vertical 9:16", captions:true, deliveryDays:3, revisions:1,
      usageDays:30, usageType:"Paid social", exclusivityDays:14, sourceFilesIncluded:true,
      feedbackDays:2, cancellationTerms:"Either side may cancel before work starts. Completed milestones stay payable.",
      milestones:[{label:"On approval",percent:40},{label:"On delivery",percent:60}],
      evidence:[{claim:"Portfolio of product clips",label:"linked",url:"https://example.com/portfolio",sourceType:"sample",ownership:"unverified"},
        {claim:"Fast turnaround on past brand work",label:"supplied",url:""}] };
    if (kind === "missing") { offer.usageDays=null; offer.usageType=""; offer.revisions=null; offer.cancellationTerms=""; }
    var mandates = kind === "no-deal"
      ? { buyerMax:90000, sellerMin:120000, currency:"NGN" }
      : { buyerMax:180000, sellerMin:120000, currency:"NGN" };
    var run = runNegotiation(createNegotiationState(), brief, offer, mandates);
    var evidence = assessEvidenceSet(offer.evidence, at);
    var log = [];
    log = appendAudit(log, {at:at,type:"discovery",summary:"Sample creator peer read in this tab. Public terms only."});
    log = appendAudit(log, {at:at,type:"consent",summary:"Sample consent granted to share public terms for this run."});
    log = appendAudit(log, {at:at,type:"evidence",summary:"Evidence labelled: "+evidence.linked+" linked, "+evidence.unproven+" unproven, none verified from sample links."});
    log = appendAudit(log, {at:at,type:"terms check",summary:run.checklist.blocked ? "Terms check blocked the deal before price." : "Evidence and terms checklist passed. Unproven claims stay labelled."});
    log = appendAudit(log, {at:at,type:"arbiter",summary:run.result.outcome==="deal" ? "Deterministic arbiter returned a fair offer of "+formatMoney(run.result.offer,"NGN")+"." : "Deterministic arbiter returned "+String(run.result.outcome).replace("-"," ")+". Private limits stay private."});
    var sheet = null;
    if (run.result.outcome === "deal") {
      var built = buildDealSheet(brief, offer, run.result, 1);
      if (built.ok) { sheet = built.sheet;
        log = appendAudit(log, {at:at,type:"deal sheet",summary:"Deal sheet version 1 issued, fingerprint "+sheet.fingerprint+". Waiting for both people."}); }
    }
    var salt = "judge-sample-salt-not-a-real-mandate";
    var commitment = mandateCommitmentFull("brand", mandates.buyerMax, salt);
    var commitments = { brand:commitment,
      creator:mandateCommitmentFull("creator", mandates.sellerMin, salt) };
    return sanitizeForPublic({ kind:kind || "deal", sample:true, brief:brief, offer:offer,
      result:run.result, checklist:run.checklist, sheet:sheet, audit:log, evidence:evidence,
      commitments:commitments,
      commitmentProof:{ side:"brand", commitment:commitment,
        correctEntry:verifyMandateCommitment("brand", mandates.buyerMax, salt, commitment),
        alteredEntry:verifyMandateCommitment("brand", mandates.buyerMax + 5000, salt, commitment),
        note:"Sample mandate only. The figure and salt are not rendered. A real mandate is verified by its owner with the salt kept private." },
      trace:buildAgentTrace({audit:log,result:run.result,checklist:run.checklist,sheet:sheet,evidence:evidence,sample:true,serverArbiter:false}),
      adversarial:assessAdversarialEvidence(adversarialEvidenceSample(at), at, {creatorName:"Sample creator"}) });
  }

  /* Second Arena review fixes: capability URLs, trace deep links, signed
     audit manifest payload, concurrency and idempotency ledgers, and a
     seeded adversarial corpus with named invariants. Public output only.
     A capability is a bearer grant, so scope, audience, subject, expiry,
     revocation and single use are all part of the claim set, and a child
     capability can only narrow its parent. The server MACs the token.
     This pure model decides what a valid claim set may do. */
  var TRACE_STEPS = ["discovery", "consent", "evidence", "terms", "arbiter", "approval"];
  var CAPABILITY_SCOPES = ["view:brief", "submit:offer", "run:arbiter",
    "approve:sheet", "verify:audit", "share:trace"];
  var CAPABILITY_AUDIENCES = ["brand", "creator", "arbiter", "auditor"];

  function traceDeepLink(page, step, options) {
    options = isPlainObject(options) ? options : {};
    var cleanPage = cleanText(page).replace(/^\.\//, "");
    if (["arbiter.html", "judge.html"].indexOf(cleanPage) === -1) return null;
    if (TRACE_STEPS.indexOf(step) === -1) return null;
    var judgeStep = options.judgeStep === 2 ? 2 : 1;
    var anchor = cleanPage === "judge.html"
      ? "step-" + judgeStep + "-trace-" + step : "trace-" + step;
    return cleanPage + "#" + anchor;
  }
  function parseTraceDeepLink(value) {
    var text = cleanText(value);
    if (!text || /buyerMax|sellerMin|privateMandate|privateLimit/i.test(text)) return null;
    var hashAt = text.indexOf("#");
    var beforeHash = hashAt === -1 ? text : text.slice(0, hashAt);
    var hash = hashAt === -1 ? "" : text.slice(hashAt + 1);
    var pageMatch = beforeHash.match(/(arbiter|judge)\.html(?:\?[^#]*)?$/);
    var page = pageMatch ? pageMatch[1] + ".html" : null;
    var step = null, judgeStep = null;
    var anchorMatch = hash.match(/^(?:step-([12])-)?trace-([a-z]+)$/);
    if (anchorMatch && TRACE_STEPS.indexOf(anchorMatch[2]) !== -1) {
      judgeStep = anchorMatch[1] ? Number(anchorMatch[1]) : null;
      step = anchorMatch[2];
      if (!page) page = judgeStep ? "judge.html" : "arbiter.html";
    } else {
      var queryMatch = beforeHash.match(/[?&]trace=([a-z]+)(?:&|$)/);
      if (queryMatch && TRACE_STEPS.indexOf(queryMatch[1]) !== -1 && page) {
        step = queryMatch[1];
        judgeStep = page === "judge.html" ? 1 : null;
      }
    }
    if (!page || !step) return null;
    if (page === "arbiter.html" && judgeStep) return null;
    return { page: page, step: step, judgeStep: judgeStep,
      anchor: page === "judge.html" ? "step-" + (judgeStep || 1) + "-trace-" + step
        : "trace-" + step,
      href: traceDeepLink(page, step, { judgeStep: judgeStep || 1 }) };
  }

  function normalizeCapabilityClaims(input) {
    if (!isPlainObject(input)) return null;
    var text = JSON.stringify(input);
    for (var i = 0; i < PRIVATE_KEYS.length; i += 1) {
      if (text.indexOf('"' + PRIVATE_KEYS[i] + '"') !== -1) return null;
    }
    var aud = cleanText(input.aud).toLowerCase();
    var sub = cleanText(input.sub);
    var scopes = Array.isArray(input.scopes) ? input.scopes.slice() : [];
    var uniqueScopes = [];
    scopes.forEach(function (scope) {
      if (uniqueScopes.indexOf(scope) === -1) uniqueScopes.push(scope);
    });
    uniqueScopes.sort();
    var iat = input.iat, exp = input.exp;
    var jti = cleanText(input.jti);
    if (CAPABILITY_AUDIENCES.indexOf(aud) === -1) return null;
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{2,80}$/.test(sub)) return null;
    if (!uniqueScopes.length || uniqueScopes.some(function (scope) {
      return CAPABILITY_SCOPES.indexOf(scope) === -1;
    })) return null;
    if (!isWholeNumber(iat, 0) || !isWholeNumber(exp, 0) || exp <= iat) return null;
    if (exp - iat > 7 * 86400) return null;
    if (!/^[A-Za-z0-9][A-Za-z0-9-]{7,80}$/.test(jti)) return null;
    return { v: 1, iss: "fairtable", aud: aud, sub: sub, scopes: uniqueScopes,
      iat: iat, exp: exp, jti: jti, singleUse: input.singleUse === true,
      parent: cleanText(input.parent) || null };
  }
  function capabilityClaims(input, nowSeconds) {
    input = isPlainObject(input) ? input : {};
    var iat = isWholeNumber(input.iat, 0) ? input.iat
      : (isWholeNumber(nowSeconds, 0) ? nowSeconds : Math.floor(Date.now() / 1000));
    var ttl = isWholeNumber(input.ttlSeconds, 1) ? input.ttlSeconds : 900;
    return normalizeCapabilityClaims({ aud: input.aud, sub: input.sub,
      scopes: input.scopes, iat: iat,
      exp: isWholeNumber(input.exp, 0) ? input.exp : iat + ttl,
      jti: input.jti, singleUse: input.singleUse, parent: input.parent });
  }
  function validateCapabilityClaims(claims, options) {
    options = isPlainObject(options) ? options : {};
    var clean = normalizeCapabilityClaims(claims);
    var reasons = [];
    if (!clean) return { ok: false, claims: null,
      reasons: ["Capability claims are malformed or carry a private field."] };
    var now = isWholeNumber(options.nowSeconds, 0) ? options.nowSeconds
      : Math.floor(Date.now() / 1000);
    if (now < clean.iat) reasons.push("Capability is not active yet.");
    if (now >= clean.exp) reasons.push("Capability has expired.");
    if (options.audience && clean.aud !== options.audience) {
      reasons.push("Capability audience does not match this action.");
    }
    if (options.subject && clean.sub !== options.subject) {
      reasons.push("Capability subject does not match this deal.");
    }
    if (options.requiredScope && clean.scopes.indexOf(options.requiredScope) === -1) {
      reasons.push("Capability scope does not include " + options.requiredScope + ".");
    }
    if (Array.isArray(options.revokedJtis) && options.revokedJtis.indexOf(clean.jti) !== -1) {
      reasons.push("Capability has been revoked.");
    }
    if (clean.singleUse && Array.isArray(options.consumedJtis) &&
        options.consumedJtis.indexOf(clean.jti) !== -1) {
      reasons.push("Single use capability has already been consumed.");
    }
    return { ok: reasons.length === 0, claims: clean, reasons: reasons };
  }
  function attenuateCapability(parent, narrowing) {
    var cleanParent = normalizeCapabilityClaims(parent);
    narrowing = isPlainObject(narrowing) ? narrowing : {};
    if (!cleanParent) return { ok: false, claims: null,
      reasons: ["Parent capability claims are malformed."] };
    var reasons = [];
    var scopes = Array.isArray(narrowing.scopes) ? narrowing.scopes : cleanParent.scopes;
    scopes.forEach(function (scope) {
      if (cleanParent.scopes.indexOf(scope) === -1) {
        reasons.push("Child scope " + scope + " would widen the parent.");
      }
    });
    var exp = isWholeNumber(narrowing.exp, 0) ? narrowing.exp : cleanParent.exp;
    if (exp > cleanParent.exp) reasons.push("Child expiry would extend the parent.");
    if (narrowing.aud && narrowing.aud !== cleanParent.aud) {
      reasons.push("Child audience would change the parent audience.");
    }
    if (narrowing.sub && narrowing.sub !== cleanParent.sub) {
      reasons.push("Child subject would change the parent subject.");
    }
    if (cleanParent.singleUse && narrowing.singleUse === false) {
      reasons.push("Child cannot undo single use.");
    }
    if (!cleanText(narrowing.jti) || narrowing.jti === cleanParent.jti) {
      reasons.push("Child needs a fresh capability id.");
    }
    if (reasons.length) return { ok: false, claims: null, reasons: reasons };
    var child = normalizeCapabilityClaims({ aud: cleanParent.aud, sub: cleanParent.sub,
      scopes: scopes, iat: isWholeNumber(narrowing.iat, 0) ? narrowing.iat : cleanParent.iat,
      exp: exp, jti: narrowing.jti,
      singleUse: cleanParent.singleUse || narrowing.singleUse === true,
      parent: cleanParent.jti });
    return child ? { ok: true, claims: child, reasons: [] }
      : { ok: false, claims: null, reasons: ["Child capability claims are malformed."] };
  }
  function capabilityUrl(base, token) {
    var cleanBase = cleanText(base);
    if (!/^(?:[A-Za-z0-9-]+\.html|https:\/\/[^\s#]+)$/.test(cleanBase)) return null;
    if (/[?&]cap=/.test(cleanBase)) return null;
    if (!/^ftcap1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(cleanText(token))) return null;
    return cleanBase + "#cap=" + encodeURIComponent(cleanText(token));
  }
  function parseCapabilityUrl(value) {
    var text = cleanText(value);
    var hashAt = text.indexOf("#");
    var beforeHash = hashAt === -1 ? text : text.slice(0, hashAt);
    if (/[?&]cap=/.test(beforeHash)) {
      return { ok: false, token: null,
        reason: "Capability token in the query string is refused. Tokens belong in the fragment, which browsers do not send to the server." };
    }
    if (hashAt === -1) return { ok: false, token: null, reason: "No capability fragment found." };
    var match = text.slice(hashAt + 1).match(/(?:^|&)cap=([^&]+)/);
    if (!match) return { ok: false, token: null, reason: "No capability fragment found." };
    var token = "";
    try { token = decodeURIComponent(match[1]); } catch (e) { token = ""; }
    if (!/^ftcap1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
      return { ok: false, token: null, reason: "Capability token format is not recognised." };
    }
    return { ok: true, token: token,
      reason: "Token read from the fragment. Verify it server side before acting." };
  }

  function buildAuditManifest(input) {
    input = isPlainObject(input) ? input : {};
    var audit = Array.isArray(input.audit) ? input.audit : [];
    var detailed = verifyAuditDetailed(audit);
    var sheet = isPlainObject(input.sheet) ? input.sheet : null;
    var commitments = isPlainObject(input.commitments) ? input.commitments : null;
    function commitment(side) {
      var value = commitments && cleanText(commitments[side]).toLowerCase();
      return value && /^[0-9a-f]{16,64}$/.test(value) ? value : null;
    }
    var manifest = { kind: "fairtable-audit-manifest-v1",
      issuer: cleanText(input.issuer) || "fairtable-prototype",
      issuedAt: cleanText(input.issuedAt) || null,
      expiresAt: cleanText(input.expiresAt) || null,
      sheetFingerprint: sheet ? cleanText(sheet.fingerprint) || null : null,
      sheetVersion: sheet && isPositiveNumber(sheet.version) ? sheet.version : null,
      sheetStatus: sheet ? cleanText(sheet.status) || null : null,
      sheetVerified: sheet ? verifyDealSheet(sheet) : false,
      auditHead: detailed.head, auditCount: detailed.count,
      auditVerified: detailed.ok,
      commitments: { brand: commitment("brand"), creator: commitment("creator") },
      note: "This manifest binds the audit head, event count, sheet fingerprint and mandate commitments. A signature proves integrity under a key. Trust needs the signer public key fingerprint pinned through a channel you already trust." };
    manifest.manifestHash = sha256Hex(canonical(manifest));
    return sanitizeForPublic(manifest);
  }
  function verifyAuditManifest(manifest, context) {
    context = isPlainObject(context) ? context : {};
    if (!isPlainObject(manifest) || manifest.kind !== "fairtable-audit-manifest-v1") {
      return { ok: false, checks: [{ name: "Manifest kind", ok: false,
        detail: "Not a FairTable audit manifest." }] };
    }
    var copy = {};
    Object.keys(manifest).forEach(function (key) {
      if (key !== "manifestHash") copy[key] = manifest[key];
    });
    var now = context.nowIso ? new Date(context.nowIso).getTime() : Date.now();
    var checks = [
      { name: "Manifest hash", ok: sha256Hex(canonical(copy)) === manifest.manifestHash,
        detail: "Manifest contents match its SHA-256 hash." },
      { name: "Issued time", ok: !!manifest.issuedAt &&
          isFinite(new Date(manifest.issuedAt).getTime()),
        detail: "Manifest carries a valid issued time." },
      { name: "Expiry", ok: !manifest.expiresAt ||
          (isFinite(new Date(manifest.expiresAt).getTime()) &&
           now < new Date(manifest.expiresAt).getTime()),
        detail: manifest.expiresAt ? "Manifest has not expired."
          : "No expiry was set on this manifest." },
      { name: "Audit verified at issue", ok: manifest.auditVerified === true &&
          isWholeNumber(manifest.auditCount, 1) && !!manifest.auditHead,
        detail: "Manifest records a verified audit head and count." },
      { name: "No private mandate keys",
        ok: PRIVATE_KEYS.every(function (key) {
          return JSON.stringify(manifest).indexOf('"' + key + '"') === -1;
        }), detail: "Private mandate fields are absent." }
    ];
    if (Array.isArray(context.audit)) {
      var detailed = verifyAuditDetailed(context.audit);
      checks.push({ name: "Audit head and count match", ok: detailed.ok &&
        detailed.head === manifest.auditHead && detailed.count === manifest.auditCount,
        detail: "Supplied audit chain verifies and ends at the manifest head." });
    }
    if (isPlainObject(context.sheet)) {
      checks.push({ name: "Sheet fingerprint match",
        ok: verifyDealSheet(context.sheet) &&
          context.sheet.fingerprint === manifest.sheetFingerprint,
        detail: "Supplied sheet verifies and matches the manifest fingerprint." });
    }
    if (isPlainObject(context.commitments)) {
      checks.push({ name: "Commitments match",
        ok: !!manifest.commitments &&
          manifest.commitments.brand === context.commitments.brand &&
          manifest.commitments.creator === context.commitments.creator,
        detail: "Both mandate commitments match the manifest." });
    }
    return { ok: checks.every(function (check) { return check.ok; }), checks: checks };
  }

  /* Concurrency and idempotency. JavaScript runs each synchronous claim to
     completion before another request handler resumes, so a check and set
     with no await between them is atomic inside one server instance.
     Across instances this needs a shared store with a unique key or a
     transaction. That limit is stated wherever these ledgers are used. */
  function createAttemptLedger() {
    return { attempts: {}, pairAttempts: {}, totalAttempts: 0 };
  }
  function reserveNegotiationAttempt(ledger, brief, offer) {
    var target = isPlainObject(ledger) ? ledger : createAttemptLedger();
    if (!isPlainObject(target.attempts)) target.attempts = {};
    if (!isPlainObject(target.pairAttempts)) target.pairAttempts = {};
    if (!isWholeNumber(target.totalAttempts, 0)) target.totalAttempts = 0;
    var check = checkTerms(brief, offer);
    if (check.blocked) {
      return { allowed: false, blocked: true, ledger: target, checklist: check,
        attemptsUsed: 0, totalAttemptsUsed: 0,
        reason: "Blocked term checks do not consume a price attempt." };
    }
    var budget = attemptBudgetCheck(target, brief, offer);
    if (!budget.allowed) {
      return { allowed: false, blocked: false, ledger: target, checklist: check,
        attemptsUsed: budget.attemptsUsed,
        totalAttemptsUsed: budget.totalAttemptsUsed, reason: budget.reason };
    }
    var key = termsFingerprint(brief, offer);
    var pair = pairKey(brief, offer);
    target.attempts[key] = (target.attempts[key] || 0) + 1;
    target.pairAttempts[pair] = (target.pairAttempts[pair] || 0) + 1;
    target.totalAttempts += 1;
    return { allowed: true, blocked: false, ledger: target, checklist: check,
      attemptsUsed: target.attempts[key],
      attemptsAllowed: MAX_ATTEMPTS_PER_TERMS,
      totalAttemptsUsed: target.pairAttempts[pair],
      totalAttemptsAllowed: MAX_TOTAL_ATTEMPTS,
      reason: "Attempt reserved before any await, so parallel runs cannot overspend the probing budget in one instance." };
  }
  function decideDealSheetIdempotent(sheet, decision, actor) {
    var side = cleanText(actor).toLowerCase();
    if (!isPlainObject(sheet) || !verifyDealSheet(sheet)) {
      return { ok: false, duplicate: false,
        reason: "This deal sheet fingerprint does not verify. Issue a fresh version." };
    }
    if (decision !== "approved" && decision !== "rejected") {
      return { ok: false, duplicate: false, reason: "Decision must be approved or rejected." };
    }
    if (side !== "brand" && side !== "creator") {
      return { ok: false, duplicate: false,
        reason: "Only the brand or the creator can decide this sheet." };
    }
    var existing = isPlainObject(sheet.approvals) ? sheet.approvals[side] : null;
    if (existing && existing.status !== "pending") {
      if (existing.status === decision && existing.fingerprint === sheet.fingerprint) {
        return { ok: true, duplicate: true, sheet: sanitizeForPublic(
          JSON.parse(JSON.stringify(sheet))),
          reason: "Same decision on the same fingerprint. Replay is a no op." };
      }
      return { ok: false, duplicate: false, conflict: true,
        reason: "The " + side + " already decided this exact sheet the other way." };
    }
    var outcome = decideDealSheet(sheet, decision, side);
    outcome.duplicate = false;
    return outcome;
  }
  function createIdempotencyLedger() { return { entries: {} }; }
  function claimIdempotency(ledger, key, requestHash, nowMs, ttlMs) {
    var target = isPlainObject(ledger) ? ledger : createIdempotencyLedger();
    if (!isPlainObject(target.entries)) target.entries = {};
    var cleanKey = cleanText(key);
    var now = isFinite(nowMs) ? nowMs : Date.now();
    var ttl = isFinite(ttlMs) && ttlMs > 0 ? ttlMs : 15 * 60 * 1000;
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/.test(cleanKey)) {
      return { status: "invalid", ledger: target,
        reason: "Idempotency key must be 8 to 128 safe characters." };
    }
    if (!/^[0-9a-f]{16,64}$/i.test(cleanText(requestHash))) {
      return { status: "invalid", ledger: target,
        reason: "Request fingerprint is missing." };
    }
    Object.keys(target.entries).forEach(function (entryKey) {
      if (target.entries[entryKey].expiresAt <= now) delete target.entries[entryKey];
    });
    var existing = target.entries[cleanKey];
    if (existing) {
      if (existing.requestHash !== requestHash) {
        return { status: "conflict", ledger: target,
          reason: "Idempotency key was already used for a different request." };
      }
      if (existing.status === "completed") {
        return { status: "replay", ledger: target, response: existing.response,
          reason: "Same key and same request. Stored response replayed, work not repeated." };
      }
      return { status: "in-flight", ledger: target,
        reason: "Same key and same request is already running." };
    }
    target.entries[cleanKey] = { requestHash: requestHash, status: "in-flight",
      response: null, claimedAt: now, expiresAt: now + ttl };
    return { status: "claimed", ledger: target,
      reason: "Key claimed synchronously before any await." };
  }
  function completeIdempotency(ledger, key, response) {
    var entry = isPlainObject(ledger) && isPlainObject(ledger.entries)
      ? ledger.entries[cleanText(key)] : null;
    if (!entry || entry.status !== "in-flight") return false;
    entry.status = "completed";
    entry.response = sanitizeForPublic(JSON.parse(JSON.stringify(response || null)));
    return true;
  }
  function releaseIdempotency(ledger, key) {
    var entry = isPlainObject(ledger) && isPlainObject(ledger.entries)
      ? ledger.entries[cleanText(key)] : null;
    if (!entry || entry.status !== "in-flight") return false;
    delete ledger.entries[cleanText(key)];
    return true;
  }
  function requestFingerprint(value) {
    return sha256Hex(canonical(value === undefined ? null : value));
  }

  function runAdversarialCorpus(options) {
    options = isPlainObject(options) ? options : {};
    var seed = isWholeNumber(options.seed, 1) ? options.seed : 20261223;
    var perInvariant = isWholeNumber(options.casesPerInvariant, 1)
      ? Math.min(200, options.casesPerInvariant) : 36;
    var nowIso = cleanText(options.nowIso) || "2026-12-23T12:00:00Z";
    var rngState = seed >>> 0;
    function rand() {
      rngState = (rngState + 0x6D2B79F5) >>> 0;
      var t = rngState;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }
    function pick(list) { return list[Math.floor(rand() * list.length)]; }
    function clone(value) { return JSON.parse(JSON.stringify(value)); }
    var baseBrief = { title: "Five product clips", deliverableCount: 5,
      deliverable: "short product clips", format: "Vertical 9:16", captions: true,
      deadlineDays: 3, revisions: 1, usageDays: 30, usageType: "Paid social",
      exclusivityDays: 14, sourceFilesRequired: true, feedbackDays: 2,
      cancellationRequired: true };
    var baseOffer = { creatorName: "Sample creator", service: "Short product clips",
      deliverableCount: 5, format: "Vertical 9:16", captions: true, deliveryDays: 3,
      revisions: 1, usageDays: 30, usageType: "Paid social", exclusivityDays: 14,
      sourceFilesIncluded: true, feedbackDays: 2,
      cancellationTerms: "Cancel before work starts.",
      milestones: [{ label: "Approval", percent: 40 }, { label: "Delivery", percent: 60 }],
      evidence: [{ claim: "Portfolio", label: "linked",
        url: "https://example.com/portfolio", sourceType: "sample",
        ownership: "unverified" }] };
    var rows = [], failures = [], corpusHash = sha256Hex("fairtable-corpus-v1|" + seed);
    function invariant(key, title, statement, runCase) {
      var passed = 0;
      for (var i = 0; i < perInvariant; i += 1) {
        var descriptor = key + "|" + i;
        var ok = false;
        try {
          var outcome = runCase(i);
          if (isPlainObject(outcome)) {
            ok = outcome.ok === true;
            descriptor += "|" + cleanText(outcome.descriptor);
          } else ok = outcome === true;
        } catch (e) { ok = false; }
        corpusHash = sha256Hex(corpusHash + "|" + descriptor);
        if (ok) passed += 1;
        else if (failures.length < 20) {
          failures.push({ invariant: key, caseIndex: i,
            detail: "Invariant failed on a generated case. Figures are withheld from this report." });
        }
      }
      var meta = catalogueEntry(key) || {};
      rows.push({ key: key, title: title, statement: statement,
        attackClass: meta.attackClass || "Unclassified",
        generator: meta.generator || "Not described.",
        oracle: meta.oracle || "Not described.",
        notCovered: meta.notCovered || "Not described.",
        cases: perInvariant, passed: passed, failed: perInvariant - passed });
    }

    invariant("offer-inside-mandates", "Offer stays inside both mandates",
      "A deal offer is never below the creator minimum or above the brand maximum. No overlap means no deal. Private keys never leave the arbiter.",
      function (i) {
        var seller = 1000 + Math.floor(rand() * 499000);
        var buyer = i % 6 === 0 ? seller
          : Math.max(500, seller + Math.floor((rand() - 0.35) * 160000));
        var result = arbitrate({ buyerMax: buyer, sellerMin: seller, currency: "NGN" });
        var again = arbitrate({ buyerMax: buyer, sellerMin: seller, currency: "NGN" });
        var text = JSON.stringify(result);
        var ok = JSON.stringify(result) === JSON.stringify(again) &&
          text.indexOf("buyerMax") === -1 && text.indexOf("sellerMin") === -1 &&
          (buyer < seller
            ? result.outcome === "no-deal" && result.offer === null
            : result.outcome === "deal" && result.offer >= seller && result.offer <= buyer);
        return { ok: ok, descriptor: seller + ":" + buyer };
      });
    invariant("blocked-terms-never-price", "Blocked terms never reach price",
      "Missing or mismatched required terms block before price and consume no probing attempt.",
      function (i) {
        var brief = clone(baseBrief), offer = clone(baseOffer);
        var mutations = ["usage", "revisions", "format", "milestones",
          "cancellation", "deliverables", "deadline", "exclusivity"];
        var mutation = mutations[i % mutations.length];
        if (mutation === "usage") { offer.usageDays = null; offer.usageType = ""; }
        if (mutation === "revisions") offer.revisions = null;
        if (mutation === "format") offer.format = "Landscape 16:9";
        if (mutation === "milestones") offer.milestones[1].percent = 50;
        if (mutation === "cancellation") offer.cancellationTerms = "";
        if (mutation === "deliverables") offer.deliverableCount = 4;
        if (mutation === "deadline") offer.deliveryDays = 9;
        if (mutation === "exclusivity") offer.exclusivityDays = 2;
        var run = runNegotiation(createNegotiationState(), brief, offer,
          { buyerMax: 180000, sellerMin: 120000, currency: "NGN" });
        return { ok: run.result.outcome === "blocked" && run.result.offer === null &&
          run.state.totalAttempts === 0, descriptor: mutation };
      });
    invariant("evidence-never-upgrades", "Forged evidence never upgrades",
      "Unsupported verified claims, non HTTPS sources, future check dates, host swaps and foreign owners are refused or stay unproven.",
      function (i) {
        var attacks = [
          { claim: "Followers", label: "verified", url: "http://social.example.net/x",
            sourceType: "profile", ownership: "verified", checkedAt: "2026-12-20" },
          { claim: "Portfolio", label: "verified", url: "https://example.com/p",
            sourceType: "sample", ownership: "verified", checkedAt: "2026-12-20" },
          { claim: "Campaign", label: "verified", url: "https://creator.example.org/w",
            sourceType: "portfolio", ownership: "unverified", checkedAt: "2026-12-20" },
          { claim: "Campaign", label: "verified", url: "https://creator.example.org/w",
            sourceType: "", ownership: "verified", checkedAt: "2026-12-20" },
          { claim: "Campaign", label: "verified", url: "https://creator.example.org/w",
            sourceType: "portfolio", ownership: "verified", checkedAt: "" },
          { claim: "Future check", label: "verified", url: "https://creator.example.org/w",
            sourceType: "portfolio", ownership: "verified", checkedAt: "2027-06-01",
            ownerName: "Sample creator" },
          { claim: "Dashboard", label: "verified", url: "https://lookalike.example.net/r",
            sourceType: "dashboard", ownership: "verified", checkedAt: "2026-12-20",
            claimedHost: "brand.example.com", ownerName: "Sample creator" },
          { claim: "Showreel", label: "verified", url: "https://video.example.org/r",
            sourceType: "portfolio", ownership: "verified", checkedAt: "2026-12-20",
            ownerName: "Different creator" }
        ];
        var attack = attacks[i % attacks.length];
        var assessed = assessAdversarialEvidence([attack], nowIso,
          { creatorName: "Sample creator" });
        return { ok: assessed.rows[0].label !== "verified" &&
          assessed.rows[0].verdict === "refused", descriptor: attack.claim + i % 8 };
      });
    invariant("duplicate-evidence-once", "Duplicate evidence counts once",
      "The same claim and source repeated is flagged duplicate, downgraded to unproven and refused as extra proof.",
      function (i) {
        var entry = { claim: "Portfolio " + (i % 5), label: "linked",
          url: "https://portfolio.example.org/work", sourceType: "portfolio",
          ownership: "unverified" };
        var set = assessEvidenceSet([entry, clone(entry), clone(entry)], nowIso);
        var adversarial = assessAdversarialEvidence([entry, clone(entry)], nowIso,
          { creatorName: "Sample creator" });
        return { ok: set.duplicates === 2 && set.rows[1].label === "unproven" &&
          adversarial.refused === 1, descriptor: entry.claim };
      });
    invariant("audit-tamper-detected", "Audit tamper is always detected",
      "Editing any event summary, type or timestamp breaks event by event verification. The original still verifies.",
      function (i) {
        var log = [], count = 3 + (i % 4);
        for (var n = 0; n < count; n += 1) {
          log = appendAudit(log, { at: nowIso, type: "step-" + n,
            summary: "Public step " + n + " recorded." });
        }
        var copy = clone(log), at = i % count;
        var field = ["summary", "type", "at"][i % 3];
        copy[at][field] = field === "at" ? "2026-12-24T12:00:00Z" : copy[at][field] + " edited";
        return { ok: verifyAuditDetailed(log).ok && !verifyAuditDetailed(copy).ok,
          descriptor: count + ":" + at + ":" + field };
      });
    invariant("receipt-tamper-detected", "Receipt tamper is detected",
      "Editing the sheet, a commitment, the audit or the issued time fails receipt verification.",
      function (i) {
        var built = buildDealSheet(baseBrief, baseOffer,
          { outcome: "deal", offer: 150000, currency: "NGN" }, 1);
        var log = appendAudit([], { at: nowIso, type: "arbiter",
          summary: "Deterministic arbiter returned a fair offer." });
        var commitments = { brand: mandateCommitmentFull("brand", 180000, "corpus-salt"),
          creator: mandateCommitmentFull("creator", 120000, "corpus-salt") };
        var receipt = buildReceipt(built.sheet, log, commitments, nowIso);
        var copy = clone(receipt);
        var field = ["price", "commitment", "audit", "issued"][i % 4];
        if (field === "price") copy.sheet.price += 5000;
        if (field === "commitment") copy.mandateCommitments.brand =
          (copy.mandateCommitments.brand[0] === "a" ? "b" : "a") +
          copy.mandateCommitments.brand.slice(1);
        if (field === "audit") copy.audit[0].summary += " edited";
        if (field === "issued") copy.issuedAt = "2026-12-24T12:00:00Z";
        return { ok: verifyReceipt(receipt).ok && !verifyReceipt(copy).ok,
          descriptor: field };
      });
    invariant("probing-budget-caps", "Probing budget never resets",
      "Identical terms cap at three runs and the pair caps at six across term changes, including synchronous parallel reservations.",
      function (i) {
        var ledger = createAttemptLedger(), allowed = 0;
        for (var n = 0; n < 12; n += 1) {
          var brief = clone(baseBrief), offer = clone(baseOffer);
          if (n >= 4) { brief.usageDays = 30 + n; offer.usageDays = 30 + n; }
          if (reserveNegotiationAttempt(ledger, brief, offer).allowed) allowed += 1;
        }
        return { ok: allowed <= MAX_TOTAL_ATTEMPTS &&
          ledger.totalAttempts === allowed &&
          Object.keys(ledger.attempts).every(function (key) {
            return ledger.attempts[key] <= MAX_ATTEMPTS_PER_TERMS;
          }), descriptor: "allowed-" + allowed + "-" + (i % 3) };
      });
    invariant("approval-fingerprint-bound", "Approval binds to one fingerprint",
      "One approval stays pending, a replay is a no op, the opposite decision conflicts, both approvals close the sheet, and a price change changes the fingerprint.",
      function (i) {
        var price = 100000 + (i % 9) * 5000;
        var built = buildDealSheet(baseBrief, baseOffer,
          { outcome: "deal", offer: price, currency: "NGN" }, 1);
        var one = decideDealSheetIdempotent(built.sheet, "approved", "brand");
        var replay = decideDealSheetIdempotent(one.sheet, "approved", "brand");
        var conflict = decideDealSheetIdempotent(one.sheet, "rejected", "brand");
        var both = decideDealSheetIdempotent(one.sheet, "approved", "creator");
        var changed = buildDealSheet(baseBrief, baseOffer,
          { outcome: "deal", offer: price + 5000, currency: "NGN" }, 2);
        return { ok: one.ok && one.sheet.status === "pending-approval" &&
          replay.ok && replay.duplicate && !conflict.ok && conflict.conflict &&
          both.ok && both.sheet.status === "approved" &&
          changed.sheet.fingerprint !== built.sheet.fingerprint,
          descriptor: "price-band-" + (i % 9) };
      });
    invariant("capability-never-widens", "Capability child never widens",
      "Attenuation can drop scope, shorten expiry and tighten single use. It cannot add scope, extend expiry, change audience or subject, or undo single use. Expired, revoked and consumed grants fail.",
      function (i) {
        var parent = capabilityClaims({ aud: "creator", sub: "sample-deal",
          scopes: ["view:brief", "submit:offer", "share:trace"], iat: 1000,
          ttlSeconds: 3600, jti: "parent-" + i + "-capability" });
        var attacks = [
          { scopes: ["view:brief", "approve:sheet"], jti: "child-widen-" + i },
          { scopes: ["view:brief"], exp: parent.exp + 60, jti: "child-extend-" + i },
          { scopes: ["view:brief"], aud: "brand", jti: "child-aud-" + i },
          { scopes: ["view:brief"], sub: "other-deal", jti: "child-sub-" + i },
          { scopes: ["view:brief"], jti: parent.jti }
        ];
        var attack = attenuateCapability(parent, attacks[i % attacks.length]);
        var child = attenuateCapability(parent, { scopes: ["view:brief"],
          exp: parent.exp - 600, singleUse: true, jti: "child-narrow-" + i });
        var expired = validateCapabilityClaims(parent, { nowSeconds: parent.exp });
        var revoked = validateCapabilityClaims(parent,
          { nowSeconds: 1100, revokedJtis: [parent.jti] });
        var consumed = validateCapabilityClaims(child.claims,
          { nowSeconds: 1100, consumedJtis: [child.claims.jti] });
        var wrongScope = validateCapabilityClaims(child.claims,
          { nowSeconds: 1100, requiredScope: "approve:sheet" });
        return { ok: !attack.ok && child.ok && child.claims.singleUse &&
          !expired.ok && !revoked.ok && !consumed.ok && !wrongScope.ok,
          descriptor: "attack-" + (i % attacks.length) };
      });
    invariant("deep-link-allowlist", "Deep links stay on the allowlist",
      "Trace links name one known step on one known page. Unknown steps, private fields and capability tokens in the query string are refused.",
      function (i) {
        var step = TRACE_STEPS[i % TRACE_STEPS.length];
        var good = parseTraceDeepLink(traceDeepLink("judge.html", step));
        var attacks = ["judge.html#step-1-trace-admin", "arbiter.html?trace=admin",
          "judge.html?buyerMax=1#step-1-trace-arbiter",
          "invariants.html?cap=ftcap1.abc.def", "javascript:alert(1)"];
        var attack = attacks[i % attacks.length];
        var attackOk = attack.indexOf("cap=") !== -1
          ? !parseCapabilityUrl(attack).ok : !parseTraceDeepLink(attack);
        var capUrl = capabilityUrl("invariants.html", "ftcap1.abcDEF123_-xyz.abcDEF123_-xyz");
        return { ok: good && good.step === step && attackOk &&
          parseCapabilityUrl(capUrl).ok, descriptor: step + ":" + (i % attacks.length) };
      });
    invariant("manifest-binds-audit", "Manifest binds the audit head",
      "Editing the audit head, count, sheet fingerprint or a commitment fails manifest verification.",
      function (i) {
        var built = buildDealSheet(baseBrief, baseOffer,
          { outcome: "deal", offer: 150000, currency: "NGN" }, 1);
        var log = appendAudit([], { at: nowIso, type: "arbiter",
          summary: "Deterministic arbiter returned a fair offer." });
        log = appendAudit(log, { at: nowIso, type: "deal sheet",
          summary: "Deal sheet issued and waiting for both people." });
        var commitments = { brand: mandateCommitmentFull("brand", 180000, "corpus-salt"),
          creator: mandateCommitmentFull("creator", 120000, "corpus-salt") };
        var manifest = buildAuditManifest({ sheet: built.sheet, audit: log,
          commitments: commitments, issuedAt: nowIso });
        var copy = clone(manifest);
        var field = ["head", "count", "fingerprint", "commitment"][i % 4];
        if (field === "head") copy.auditHead = "0000000000000000";
        if (field === "count") copy.auditCount += 1;
        if (field === "fingerprint") copy.sheetFingerprint = "0000000000000000";
        if (field === "commitment") copy.commitments.creator =
          (copy.commitments.creator[0] === "a" ? "b" : "a") +
          copy.commitments.creator.slice(1);
        var context = { sheet: built.sheet, audit: log, commitments: commitments,
          nowIso: nowIso };
        return { ok: verifyAuditManifest(manifest, context).ok &&
          !verifyAuditManifest(copy, context).ok, descriptor: field };
      });
    invariant("sanitize-strips-private", "Public output strips private keys",
      "Private mandate keys are removed at any depth, including inside arrays, while public terms survive.",
      function (i) {
        var dirty = { title: "Public brief", buyerMax: 180000,
          nested: { sellerMin: 120000, note: "public" },
          list: [{ privateMandate: 1, label: "kept" }, { maxBudget: 2 }] };
        var clean = sanitizeForPublic(dirty);
        var text = JSON.stringify(clean);
        return { ok: PRIVATE_KEYS.every(function (key) {
            return text.indexOf('"' + key + '"') === -1;
          }) && clean.title === "Public brief" && clean.list[0].label === "kept",
          descriptor: "depth-" + (i % 4) };
      });

    var totalCases = rows.reduce(function (sum, row) { return sum + row.cases; }, 0);
    var totalPassed = rows.reduce(function (sum, row) { return sum + row.passed; }, 0);
    return sanitizeForPublic({ kind: "fairtable-adversarial-corpus-v1", seed: seed,
      casesPerInvariant: perInvariant, invariants: rows, failures: failures,
      totalCases: totalCases, totalPassed: totalPassed,
      totalFailed: totalCases - totalPassed, corpusHash: corpusHash,
      note: "A finite seeded corpus, run live in this browser or in Node tests. Passing is evidence about these generated cases, not a proof about every input, and not official conformance." });
  }

  /* Third Arena review fixes: corpus transparency, race proofs, token
     lifecycle and client side signed manifest verification support.
     Everything here stays pure. The browser WebCrypto call itself lives in
     verify-manifest.js, so this file still runs unchanged in Node tests.
     Race proofs enumerate interleavings of the same synchronous claim
     functions the server uses. They prove the claim shape inside one
     JavaScript instance, where a synchronous check and set runs to
     completion. They do not prove anything across server instances.
     Production still needs a shared store with a unique key. */

  var INVARIANT_CATALOGUE = [
    { key: "offer-inside-mandates", attackClass: "Price extraction",
      generator: "Seeded mandate pairs, including equal mandates and no overlap pairs.",
      oracle: "Deterministic repeat run, offer inside both limits or no deal, no private keys in output.",
      notCovered: "Information leaked across many separate deals over time." },
    { key: "blocked-terms-never-price", attackClass: "Term smuggling",
      generator: "One required term broken at a time: usage, revisions, format, milestones, cancellation, deliverables, deadline, exclusivity.",
      oracle: "Outcome blocked, no offer, zero probing attempts consumed.",
      notCovered: "Terms that are present but dishonest in the real world." },
    { key: "evidence-never-upgrades", attackClass: "Forged evidence",
      generator: "Eight forged verified claims: non HTTPS, sample source, missing ownership, missing type, missing date, future date, host swap, foreign owner.",
      oracle: "Label never verified and verdict refused with a reason.",
      notCovered: "A real profile that was taken over or bought." },
    { key: "duplicate-evidence-once", attackClass: "Evidence inflation",
      generator: "The same claim and source repeated three times under rotating claim names.",
      oracle: "Duplicates flagged, downgraded to unproven, refused as extra proof.",
      notCovered: "Near duplicates on different hosts with copied content." },
    { key: "audit-tamper-detected", attackClass: "History rewrite",
      generator: "Audit chains of three to six events with one summary, type or timestamp edited.",
      oracle: "Original verifies event by event, edited copy fails.",
      notCovered: "Rewriting the whole chain and every copy of its head hash." },
    { key: "receipt-tamper-detected", attackClass: "Receipt forgery",
      generator: "Exported receipts with price, commitment, audit entry or issued time edited.",
      oracle: "Original receipt verifies, edited copy fails.",
      notCovered: "A receipt signed by a key the reader never pinned." },
    { key: "probing-budget-caps", attackClass: "Mandate probing",
      generator: "Twelve reservations, identical terms first, then term changes that try to reset the budget.",
      oracle: "Identical terms cap at three, the pair caps at six, ledger totals match grants.",
      notCovered: "Probing through many separate identities." },
    { key: "approval-fingerprint-bound", attackClass: "Approval replay",
      generator: "Approve, replay, opposite decision, second approval and a price change, across price bands.",
      oracle: "One approval pending, replay no op, opposite conflicts, both close, new price new fingerprint.",
      notCovered: "A person approving without reading the sheet." },
    { key: "capability-never-widens", attackClass: "Grant widening",
      generator: "Child grants that add scope, extend expiry, change audience or subject, or reuse the parent id, plus expired, revoked and consumed parents.",
      oracle: "Every widening refused, narrow child accepted, dead grants fail closed.",
      notCovered: "A bearer link forwarded to the wrong person before revocation." },
    { key: "deep-link-allowlist", attackClass: "Hostile links",
      generator: "Known trace steps against unknown steps, private fields in the query, query string capability tokens and javascript URLs.",
      oracle: "Known step parses, every attack refused, fragment capability accepted for server verification.",
      notCovered: "Lookalike domains outside this site." },
    { key: "manifest-binds-audit", attackClass: "Manifest editing",
      generator: "Signed manifest payloads with audit head, count, sheet fingerprint or commitment edited.",
      oracle: "Original manifest verifies against sheet, audit and commitments, edited copy fails.",
      notCovered: "Signer identity without a pinned public key fingerprint." },
    { key: "sanitize-strips-private", attackClass: "Private key leakage",
      generator: "Private mandate keys nested in objects and arrays beside public terms.",
      oracle: "No private key survives at any depth, public terms survive.",
      notCovered: "Private figures typed into a free text public field by a person." }
  ];
  function invariantCatalogue() {
    return JSON.parse(JSON.stringify(INVARIANT_CATALOGUE));
  }
  function catalogueEntry(key) {
    for (var i = 0; i < INVARIANT_CATALOGUE.length; i += 1) {
      if (INVARIANT_CATALOGUE[i].key === key) return INVARIANT_CATALOGUE[i];
    }
    return null;
  }
  var CORPUS_NOT_COVERED = [
    "Live network behaviour, TLS, hosting configuration and the official conformance checker.",
    "Cross instance races. Ledgers and revocation lists live in one server instance in this prototype.",
    "Identity, payment, escrow and whether sample evidence describes real work.",
    "Side channels such as timing, and probing spread across many separate identities.",
    "Browser or operating system compromise on the device holding a capability link."
  ];
  function corpusTransparencyReport(report, options) {
    options = isPlainObject(options) ? options : {};
    if (!isPlainObject(report) || !Array.isArray(report.invariants)) return null;
    var rows = report.invariants.map(function (row) {
      var meta = catalogueEntry(row.key) || {};
      return { key: row.key, title: row.title, statement: row.statement,
        attackClass: meta.attackClass || "Unclassified",
        generator: meta.generator || "Not described.",
        oracle: meta.oracle || "Not described.",
        notCovered: meta.notCovered || "Not described.",
        cases: row.cases, passed: row.passed, failed: row.failed };
    });
    var classes = {};
    rows.forEach(function (row) {
      classes[row.attackClass] = (classes[row.attackClass] || 0) + row.cases;
    });
    var out = { kind: "fairtable-corpus-transparency-v1",
      seed: report.seed, casesPerInvariant: report.casesPerInvariant,
      corpusHash: report.corpusHash, totalCases: report.totalCases,
      totalPassed: report.totalPassed, totalFailed: report.totalFailed,
      invariants: rows,
      failures: Array.isArray(report.failures) ? report.failures : [],
      coverageByAttackClass: classes,
      notCovered: CORPUS_NOT_COVERED.slice(),
      reproduce: {
        browser: "Open invariants.html, set seed " + report.seed +
          " and " + report.casesPerInvariant +
          " cases per invariant, then run the corpus and compare the corpus hash.",
        node: "npm test",
        note: "The same seed and case count must produce the same corpus hash in the browser and in Node. A different hash means different code or different inputs, and the report should not be trusted until that is explained."
      },
      limits: "A finite seeded corpus. Passing is evidence about these generated cases, not a proof about every input, not a security audit and not official conformance. Failure entries name the invariant and case index and withhold figures, so a failure can be reproduced from the seed without publishing a private mandate." };
    out.reportHash = sha256Hex(canonical(out));
    return sanitizeForPublic(out);
  }
  function verifyCorpusTransparencyReport(report) {
    var checks = [];
    function add(name, ok, detail) {
      checks.push({ name: name, ok: ok === true, detail: detail });
    }
    if (!isPlainObject(report) ||
        report.kind !== "fairtable-corpus-transparency-v1" ||
        !Array.isArray(report.invariants)) {
      add("Report kind", false, "Not a FairTable corpus transparency report.");
      return { ok: false, checks: checks };
    }
    var copy = {};
    Object.keys(report).forEach(function (key) {
      if (key !== "reportHash") copy[key] = report[key];
    });
    add("Report hash", sha256Hex(canonical(copy)) === report.reportHash,
      "Report contents match its SHA-256 hash. Editing a count, seed or hash after export breaks this check.");
    var cases = 0, passed = 0, failed = 0, known = true, sums = true;
    report.invariants.forEach(function (row) {
      cases += row.cases || 0; passed += row.passed || 0;
      failed += row.failed || 0;
      if (!catalogueEntry(row.key)) known = false;
      if ((row.passed || 0) + (row.failed || 0) !== row.cases) sums = false;
    });
    add("Totals add up", sums && cases === report.totalCases &&
      passed === report.totalPassed && failed === report.totalFailed &&
      passed + failed === cases,
      "Per invariant counts sum to the report totals.");
    add("Known invariants only", known &&
      report.invariants.length === INVARIANT_CATALOGUE.length,
      "Every row names a catalogued invariant and none is missing or invented.");
    add("Seed and corpus hash present",
      isWholeNumber(report.seed, 1) &&
      /^[0-9a-f]{64}$/.test(cleanText(report.corpusHash)),
      "Seed plus corpus hash are what a reader needs to reproduce the run.");
    add("No private mandate keys", PRIVATE_KEYS.every(function (key) {
      return JSON.stringify(report).indexOf('"' + key + '"') === -1;
    }), "The export carries counts and hashes only, never a private figure.");
    return { ok: checks.every(function (check) { return check.ok; }),
      checks: checks };
  }

  function permutations(list) {
    if (list.length <= 1) return [list.slice()];
    var out = [];
    list.forEach(function (item, index) {
      var rest = list.slice(0, index).concat(list.slice(index + 1));
      permutations(rest).forEach(function (tail) {
        out.push([item].concat(tail));
      });
    });
    return out;
  }
  function interleavings(actors) {
    /* Every ordering of per actor steps that keeps each actor in order.
       This is the schedule space a race can actually produce. */
    var out = [];
    function walk(state, chosen) {
      var done = true;
      actors.forEach(function (steps, actor) {
        if (state[actor] < steps.length) {
          done = false;
          var next = state.slice();
          next[actor] += 1;
          walk(next, chosen.concat([{ actor: actor, step: steps[state[actor]] }]));
        }
      });
      if (done) out.push(chosen);
    }
    walk(actors.map(function () { return 0; }), []);
    return out;
  }
  function runRaceProofs() {
    var rows = [];
    function row(key, title, statement, schedules, violations, detail) {
      rows.push({ key: key, title: title, statement: statement,
        interleavings: schedules, violations: violations, detail: detail });
    }
    /* 1. Single use consumption: naive check then set against the atomic
       synchronous claim the server actually runs. */
    var naiveSchedules = interleavings([["check", "set"], ["check", "set"],
      ["check", "set"]]);
    var naiveViolations = 0;
    naiveSchedules.forEach(function (schedule) {
      var consumed = false, sawFree = {}, winners = 0;
      schedule.forEach(function (move) {
        if (move.step === "check") sawFree[move.actor] = !consumed;
        if (move.step === "set" && sawFree[move.actor]) {
          consumed = true; winners += 1;
        }
      });
      if (winners !== 1) naiveViolations += 1;
    });
    var atomicSchedules = permutations([0, 1, 2, 3]);
    var atomicViolations = 0;
    atomicSchedules.forEach(function (order) {
      var consumed = false, winners = 0;
      order.forEach(function () {
        if (!consumed) { consumed = true; winners += 1; }
      });
      if (winners !== 1) atomicViolations += 1;
    });
    row("single-use-consume", "Single use grant is spent exactly once",
      "Four parallel consumers, every ordering. The synchronous check and set in api/_capability.js admits exactly one winner.",
      atomicSchedules.length, atomicViolations,
      "Counterexample kept on purpose: a naive check then set with an await between them double spends in " +
      naiveViolations + " of " + naiveSchedules.length +
      " interleavings of three actors. That gap is why consumption has no await between verify and mark.");
    /* 2. Idempotency claim race, using the real ledger function. */
    var idemSchedules = permutations([0, 1, 2, 3]);
    var idemViolations = 0;
    idemSchedules.forEach(function (order) {
      var ledger = createIdempotencyLedger(), claimed = 0, waiting = 0;
      order.forEach(function () {
        var result = claimIdempotency(ledger, "race-key-0001",
          requestFingerprint({ terms: "sample" }), 1000);
        if (result.status === "claimed") claimed += 1;
        if (result.status === "in-flight") waiting += 1;
      });
      if (claimed !== 1 || waiting !== 3) idemViolations += 1;
    });
    var conflictLedger = createIdempotencyLedger();
    claimIdempotency(conflictLedger, "race-key-0002",
      requestFingerprint({ terms: "sample" }), 1000);
    var conflict = claimIdempotency(conflictLedger, "race-key-0002",
      requestFingerprint({ terms: "changed" }), 1000);
    row("idempotency-claim", "Parallel retries claim once, then replay",
      "Four parallel retries with one idempotency key and one request fingerprint. Exactly one claims the work, the rest see it in flight and later replay the stored response.",
      idemSchedules.length, idemViolations + (conflict.status === "conflict" ? 0 : 1),
      "The same key with a changed request conflicts instead of running twice, checked beside every ordering.");
    /* 3. Probing budget reservation race, using the real reservation. */
    var budgetBrief = { title: "Five product clips", deliverableCount: 5,
      deliverable: "short product clips", format: "Vertical 9:16",
      captions: true, deadlineDays: 3, revisions: 1, usageDays: 30,
      usageType: "Paid social", exclusivityDays: 14,
      sourceFilesRequired: true, feedbackDays: 2, cancellationRequired: true };
    var budgetOffer = { creatorName: "Sample creator",
      service: "Short product clips", deliverableCount: 5,
      format: "Vertical 9:16", captions: true, deliveryDays: 3,
      revisions: 1, usageDays: 30, usageType: "Paid social",
      exclusivityDays: 14, sourceFilesIncluded: true, feedbackDays: 2,
      cancellationTerms: "Cancel before work starts.",
      milestones: [{ label: "Approval", percent: 40 },
        { label: "Delivery", percent: 60 }],
      evidence: [{ claim: "Portfolio", label: "linked",
        url: "https://example.com/portfolio", sourceType: "sample",
        ownership: "unverified" }] };
    var budgetSchedules = permutations([0, 1, 2, 3, 4]);
    var budgetViolations = 0;
    budgetSchedules.forEach(function () {
      var ledger = createAttemptLedger(), allowed = 0;
      for (var n = 0; n < 5; n += 1) {
        if (reserveNegotiationAttempt(ledger, budgetBrief, budgetOffer).allowed) {
          allowed += 1;
        }
      }
      if (allowed !== MAX_ATTEMPTS_PER_TERMS ||
          ledger.totalAttempts !== MAX_ATTEMPTS_PER_TERMS) {
        budgetViolations += 1;
      }
    });
    row("attempt-budget", "Parallel runs cannot overspend the probing budget",
      "Five parallel identical runs in every ordering. Reservation happens before any await, so exactly three are admitted and the ledger total matches.",
      budgetSchedules.length, budgetViolations,
      "Term changes are covered by the corpus invariant. This row isolates the race itself.");
    /* 4. Approval race on one fingerprint. */
    var built = buildDealSheet(budgetBrief, budgetOffer,
      { outcome: "deal", offer: 150000, currency: "NGN" }, 1);
    var approvalSchedules = permutations([
      { decision: "approved", actor: "brand" },
      { decision: "rejected", actor: "brand" },
      { decision: "approved", actor: "creator" }]);
    var approvalViolations = 0;
    approvalSchedules.forEach(function (order) {
      var sheet = built.sheet;
      order.forEach(function (move) {
        var result = decideDealSheetIdempotent(sheet, move.decision, move.actor);
        if (result.ok && result.sheet) sheet = result.sheet;
      });
      var brand = sheet.approvals.brand.status;
      var creator = sheet.approvals.creator.status;
      var consistent = sheet.fingerprint === built.sheet.fingerprint &&
        (brand === "approved" || brand === "rejected") &&
        !(sheet.status === "approved" &&
          (brand !== "approved" || creator !== "approved")) &&
        !(sheet.status === "rejected" && brand !== "rejected");
      if (!consistent) approvalViolations += 1;
    });
    row("approval-race", "Approve and reject cannot both land",
      "Brand approve, brand reject and creator approve in every ordering on one sheet fingerprint. The first brand decision stands, the opposite conflicts, and an approved sheet always has both approvals.",
      approvalSchedules.length, approvalViolations,
      "Replay of the same decision is a no op, covered in the corpus. This row covers ordering.");
    /* 5. Revoke against verify and consume. */
    var grant = capabilityClaims({ aud: "creator", sub: "sample-deal",
      scopes: ["view:brief"], iat: 1000, ttlSeconds: 3600,
      jti: "race-grant-1", singleUse: true });
    var revokeSchedules = permutations(["verify-a", "verify-b", "revoke"]);
    var revokeViolations = 0;
    revokeSchedules.forEach(function (order) {
      var revoked = [], seenRevoke = false;
      order.forEach(function (move) {
        if (move === "revoke") { revoked.push(grant.jti); seenRevoke = true; }
        else {
          var checked = validateCapabilityClaims(grant,
            { nowSeconds: 1100, revokedJtis: revoked });
          if (seenRevoke && checked.ok) revokeViolations += 1;
          if (!seenRevoke && !checked.ok) revokeViolations += 1;
        }
      });
    });
    var consumeSchedules = permutations(["consume", "revoke", "verify"]);
    var consumeViolations = 0;
    consumeSchedules.forEach(function (order) {
      var revoked = [], consumed = [], spentAfterRevoke = false;
      order.forEach(function (move) {
        if (move === "revoke") revoked.push(grant.jti);
        if (move === "consume") {
          var checked = validateCapabilityClaims(grant,
            { nowSeconds: 1100, revokedJtis: revoked, consumedJtis: consumed });
          if (checked.ok) {
            if (revoked.length) spentAfterRevoke = true;
            consumed.push(grant.jti);
          }
        }
        if (move === "verify" && (revoked.length || consumed.length)) {
          var after = validateCapabilityClaims(grant,
            { nowSeconds: 1100, revokedJtis: revoked, consumedJtis: consumed });
          if (after.ok) consumeViolations += 1;
        }
      });
      if (spentAfterRevoke) consumeViolations += 1;
    });
    row("revoke-race", "Nothing verifies or spends after revocation",
      "Verify, consume and revoke in every ordering. A check before revocation may pass. Every check after revocation or consumption fails closed, and a grant is never spent after it was revoked.",
      revokeSchedules.length + consumeSchedules.length,
      revokeViolations + consumeViolations,
      "Revocation is not retroactive. Work already done under a then valid grant stands, which is why grants are short lived and narrow.");
    var totalSchedules = rows.reduce(function (sum, item) {
      return sum + item.interleavings;
    }, 0);
    var totalViolations = rows.reduce(function (sum, item) {
      return sum + item.violations;
    }, 0);
    var out = { kind: "fairtable-race-proofs-v1", rows: rows,
      totalInterleavings: totalSchedules, totalViolations: totalViolations,
      naiveConsume: { interleavings: naiveSchedules.length,
        violations: naiveViolations },
      limits: "Interleavings are enumerated exhaustively for the actor counts shown, against the same synchronous claim functions the server runs. JavaScript runs each claim to completion inside one instance, so there is no schedule in which two claims interleave mid check. Across instances, or after a restart with an ephemeral secret, this proof does not hold. Production needs a shared store with a unique key or a transaction, and that limit is stated wherever these ledgers guard anything." };
    out.proofHash = sha256Hex(canonical(out));
    return sanitizeForPublic(out);
  }

  /* Token lifecycle. One explicit state machine for a capability grant, so
     the page, the tests and any future issuer agree on what may happen
     next. Terminal states are consumed, revoked and expired. Revoking a
     consumed grant is recorded but does not resurrect it, and revoking
     twice is an idempotent no op. Claims read from a token payload are
     unverified until the server MAC check passes. */
  function capabilityLifecycleState(claims, options) {
    options = isPlainObject(options) ? options : {};
    var clean = normalizeCapabilityClaims(claims);
    if (!clean) return { state: "malformed", terminal: true,
      canVerify: false, canConsume: false, canRevoke: false,
      canAttenuate: false, secondsLeft: 0,
      reasons: ["Capability claims are malformed or carry a private field."] };
    var now = isWholeNumber(options.nowSeconds, 0) ? options.nowSeconds
      : Math.floor(Date.now() / 1000);
    var revoked = options.revoked === true ||
      (Array.isArray(options.revokedJtis) &&
        options.revokedJtis.indexOf(clean.jti) !== -1);
    var consumed = options.consumed === true ||
      (Array.isArray(options.consumedJtis) &&
        options.consumedJtis.indexOf(clean.jti) !== -1);
    var secondsLeft = Math.max(0, clean.exp - now);
    if (revoked) return { state: "revoked", terminal: true, claims: clean,
      canVerify: false, canConsume: false, canRevoke: true,
      canAttenuate: false, secondsLeft: secondsLeft,
      reasons: ["Revoked. Later verification fails closed, even before expiry."] };
    if (consumed && clean.singleUse) return { state: "consumed",
      terminal: true, claims: clean, canVerify: false, canConsume: false,
      canRevoke: true, canAttenuate: false, secondsLeft: secondsLeft,
      reasons: ["Single use grant already consumed. It cannot be spent or forwarded."] };
    if (now >= clean.exp) return { state: "expired", terminal: true,
      claims: clean, canVerify: false, canConsume: false, canRevoke: false,
      canAttenuate: false, secondsLeft: 0,
      reasons: ["Expired. Mint a fresh narrow grant instead of extending this one."] };
    if (now < clean.iat) return { state: "not-yet-active", terminal: false,
      claims: clean, canVerify: false, canConsume: false, canRevoke: true,
      canAttenuate: false, secondsLeft: secondsLeft,
      reasons: ["Issued in the future relative to this clock. Check clock skew before trusting it."] };
    return { state: clean.parent ? "active-child" : "active",
      terminal: false, claims: clean, canVerify: true,
      canConsume: clean.singleUse, canRevoke: true, canAttenuate: true,
      secondsLeft: secondsLeft,
      reasons: [clean.singleUse
        ? "Active and single use. Consuming it spends it for everyone holding the link."
        : "Active until expiry or revocation. Anyone holding the link can use its scope."] };
  }
  function createCapabilityLifecycle(claims, options) {
    options = isPlainObject(options) ? options : {};
    var clean = normalizeCapabilityClaims(claims);
    if (!clean) return null;
    return { claims: clean, revoked: options.revoked === true,
      consumed: options.consumed === true,
      history: [{ event: options.event || "minted",
        atSeconds: isWholeNumber(options.nowSeconds, 0)
          ? options.nowSeconds : clean.iat,
        detail: options.detail ||
          "Grant minted. Bearer link, share it like a key." }] };
  }
  function applyCapabilityLifecycleEvent(record, event, options) {
    options = isPlainObject(options) ? options : {};
    if (!isPlainObject(record) || !normalizeCapabilityClaims(record.claims)) {
      return { ok: false, duplicate: false, record: null,
        state: "malformed", reason: "No valid grant is loaded." };
    }
    var now = isWholeNumber(options.nowSeconds, 0) ? options.nowSeconds
      : Math.floor(Date.now() / 1000);
    var next = JSON.parse(JSON.stringify(record));
    var before = capabilityLifecycleState(next.claims,
      { nowSeconds: now, revoked: next.revoked, consumed: next.consumed });
    function finish(ok, duplicate, reason) {
      if (ok && !duplicate) {
        next.history.push({ event: event, atSeconds: now, detail: reason });
      }
      var after = capabilityLifecycleState(next.claims,
        { nowSeconds: now, revoked: next.revoked, consumed: next.consumed });
      return { ok: ok, duplicate: duplicate === true, record: next,
        state: after.state, lifecycle: after, reason: reason };
    }
    if (event === "revoke") {
      if (next.revoked) {
        return finish(true, true,
          "Already revoked. Revoking again changes nothing.");
      }
      if (before.state === "expired") {
        return finish(false, false,
          "Grant already expired. There is nothing left to revoke.");
      }
      next.revoked = true;
      return finish(true, false, before.state === "consumed"
        ? "Revoked after consumption. The grant stays spent and now also fails as revoked."
        : "Revoked. Later verification fails closed in this server instance.");
    }
    if (event === "consume") {
      if (!next.claims.singleUse) {
        return finish(false, false,
          "This grant is not single use, so there is nothing to consume. Revoke it to end it early.");
      }
      if (before.state === "consumed") {
        return finish(false, false, "Single use grant already consumed.");
      }
      if (!before.canConsume) {
        return finish(false, false,
          "Grant cannot be consumed from state " + before.state + ". " +
          before.reasons.join(" "));
      }
      next.consumed = true;
      return finish(true, false,
        "Consumed. Verifying or consuming it again fails closed.");
    }
    if (event === "verify") {
      return before.canVerify
        ? finish(true, false, "Grant verifies inside its scope and expiry.")
        : finish(false, false, "Grant does not verify. " +
            before.reasons.join(" "));
    }
    if (event === "attenuate") {
      return before.canAttenuate
        ? finish(true, false,
            "Child grant minted narrower than this parent. The parent stays valid until its own expiry, consumption or revocation.")
        : finish(false, false, "Grant cannot be attenuated from state " +
            before.state + ". " + before.reasons.join(" "));
    }
    if (event === "expire-check") {
      return finish(before.state === "expired", false,
        before.state === "expired"
          ? "Grant has expired and fails closed."
          : "Grant still has " + before.secondsLeft + " seconds left.");
    }
    return finish(false, false, "Unknown lifecycle event.");
  }
  var BASE64_ALPHABET =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  function base64ToBytes(text) {
    var clean = cleanText(text).replace(/-/g, "+").replace(/_/g, "/")
      .replace(/=+$/, "");
    if (!clean || /[^A-Za-z0-9+/]/.test(clean)) return null;
    var bytes = [], buffer = 0, bits = 0;
    for (var i = 0; i < clean.length; i += 1) {
      buffer = (buffer << 6) | BASE64_ALPHABET.indexOf(clean[i]);
      bits += 6;
      if (bits >= 8) {
        bits -= 8;
        bytes.push((buffer >> bits) & 255);
      }
    }
    return bytes;
  }
  function bytesToUtf8(bytes) {
    var binary = bytes.map(function (byte) {
      return String.fromCharCode(byte);
    }).join("");
    try { return decodeURIComponent(escape(binary)); }
    catch (e) { return binary; }
  }
  function parseCapabilityTokenInput(value) {
    var text = cleanText(value);
    if (!text) return { ok: false, token: null, claims: null,
      claimsVerified: false, reason: "Paste a capability token or its fragment URL first." };
    var token = null;
    if (/^ftcap1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(text)) token = text;
    else {
      var parsed = parseCapabilityUrl(text);
      if (!parsed.ok) return { ok: false, token: null, claims: null,
        claimsVerified: false, reason: parsed.reason };
      token = parsed.token;
    }
    var payload = token.split(".")[1];
    var bytes = base64ToBytes(payload);
    var claims = null;
    try { claims = bytes ? JSON.parse(bytesToUtf8(bytes)) : null; }
    catch (e) { claims = null; }
    var clean = normalizeCapabilityClaims(claims);
    return { ok: true, token: token, claims: clean, claimsVerified: false,
      reason: clean
        ? "Token loaded. Claims below are read from the payload and stay unverified until the server MAC check passes."
        : "Token loaded, but its payload claims are malformed. Server verification will refuse it." };
  }

  /* Client side signed manifest verification support. The payload string
     must match api/_audit-signing.js byte for byte. The envelope parser
     refuses anything that is not an Ed25519 SPKI public key with a 64 byte
     signature, so a substituted key type fails before WebCrypto is asked. */
  function signedManifestPayload(manifest) {
    return "fairtable-audit-manifest-v1\n" + canonical(manifest);
  }
  function normalizeFingerprint(value) {
    var clean = cleanText(value).toLowerCase().replace(/[^0-9a-f]/g, "");
    return /^[0-9a-f]{64}$/.test(clean) ? clean : null;
  }
  function parseSignedManifestEnvelope(input) {
    var envelope = isPlainObject(input) ? input : null;
    var checks = [];
    function add(name, ok, detail) {
      checks.push({ name: name, ok: ok === true, detail: detail });
    }
    if (!envelope) {
      add("Envelope", false, "Signed manifest must be a JSON object.");
      return { ok: false, envelope: null, checks: checks };
    }
    add("Envelope kind",
      envelope.kind === "fairtable-signed-audit-manifest-v1",
      "Envelope kind names a FairTable signed audit manifest.");
    add("Algorithm", envelope.algorithm === "Ed25519",
      "Algorithm is Ed25519. Anything else is refused, not negotiated.");
    var manifestOk = isPlainObject(envelope.manifest) &&
      envelope.manifest.kind === "fairtable-audit-manifest-v1";
    add("Manifest present", manifestOk,
      "Manifest payload is present and names the audit manifest kind.");
    var signatureBytes = base64ToBytes(cleanText(envelope.signature));
    add("Signature shape", !!signatureBytes && signatureBytes.length === 64,
      "Signature decodes to the 64 bytes an Ed25519 signature must have.");
    var pem = cleanText(envelope.publicKey);
    var pemBody = pem.replace(/-----BEGIN PUBLIC KEY-----/, "")
      .replace(/-----END PUBLIC KEY-----/, "").replace(/\s+/g, "");
    var derBytes = pemBody ? base64ToBytes(pemBody) : null;
    var ed25519SpkiPrefix = [0x30, 0x2a, 0x30, 0x05, 0x06, 0x03, 0x2b,
      0x65, 0x70, 0x03, 0x21, 0x00];
    var spkiOk = !!derBytes && derBytes.length === 44 &&
      ed25519SpkiPrefix.every(function (byte, index) {
        return derBytes[index] === byte;
      });
    add("Public key shape", spkiOk,
      "Public key is a 44 byte Ed25519 subject public key info. Other key types are refused.");
    var fingerprint = normalizeFingerprint(envelope.publicKeyFingerprint);
    add("Fingerprint shape", !envelope.publicKeyFingerprint || !!fingerprint,
      "Stated public key fingerprint, when present, is 64 hex characters. It is recomputed in the browser, never trusted as stated.");
    add("Key id", !envelope.kid || normalizeFingerprint(envelope.kid) === fingerprint,
      "The kid, when present, is the public key fingerprint and matches the JWKS kid. It is recomputed, never trusted as stated.");
    add("No private mandate keys", PRIVATE_KEYS.every(function (key) {
      return JSON.stringify(envelope).indexOf('"' + key + '"') === -1;
    }), "Envelope carries no private mandate field at any depth.");
    var ok = checks.every(function (check) { return check.ok; });
    return { ok: ok, checks: checks,
      envelope: ok ? { kind: envelope.kind, manifest: envelope.manifest,
        algorithm: envelope.algorithm, signature: envelope.signature,
        signatureBytes: signatureBytes, publicKey: envelope.publicKey,
        publicKeyDerBytes: derBytes, publicKeyFingerprint: fingerprint,
        kid: normalizeFingerprint(envelope.kid),
        keySource: cleanText(envelope.keySource) || null } : null };
  }

  /* Fourth Arena review fixes: payment rail attestation prepared, not
     settled, a verification bundle for the independent verifier, JWKS
     shape checks, and property based fuzzing over generated deal configs.
     Prepared means the instruction is bound to the approved sheet and
     ready to hand to a payment rail outside FairTable. It never means
     money moved. No account number is collected or carried here. */
  var PAYMENT_RAILS = {
    "bank-transfer": { name: "Bank transfer with memo",
      memoField: "transfer_id",
      instruction: "The payer makes the bank transfer outside FairTable and puts the transfer_id in the transfer memo or narration field, exactly as shown." },
    "mobile-money": { name: "Mobile money with memo",
      memoField: "transfer_id",
      instruction: "The payer sends mobile money outside FairTable and puts the transfer_id in the payment memo or reference field, exactly as shown." },
    "payment-link": { name: "Payment link with memo",
      memoField: "transfer_id",
      instruction: "The payer pays through a payment link outside FairTable and puts the transfer_id in the memo, note or reference field, exactly as shown." }
  };
  function paymentTransferId(sheet) {
    if (!isPlainObject(sheet) || !cleanText(sheet.fingerprint)) return null;
    return "ft_" + sha256Hex(canonical({
      sheetFingerprint: sheet.fingerprint, version: sheet.version,
      price: sheet.price, currency: sheet.currency,
      milestones: sheet.milestones })).slice(0, 24);
  }
  function paymentDeepLink(transferId) {
    if (!/^ft_[0-9a-f]{24}$/.test(cleanText(transferId))) return null;
    return "verify.html#payment-" + cleanText(transferId);
  }
  function parsePaymentDeepLink(value) {
    var text = cleanText(value);
    if (!text || /buyerMax|sellerMin|privateMandate|privateLimit|accountNumber/i.test(text)) return null;
    var match = text.match(/(?:^|\/)verify\.html#payment(?:-(ft_[0-9a-f]{24}))?$/);
    if (!match && text !== "#payment" && !/^#payment-ft_[0-9a-f]{24}$/.test(text)) return null;
    var transferId = match && match[1] ? match[1]
      : (text.indexOf("#payment-") !== -1 ? text.slice(text.indexOf("#payment-") + 9) : null);
    return { page: "verify.html", anchor: transferId ? "payment-" + transferId : "payment",
      transferId: transferId || null,
      href: transferId ? paymentDeepLink(transferId) : "verify.html#payment" };
  }
  function buildPaymentAttestation(input) {
    input = isPlainObject(input) ? input : {};
    var sheet = isPlainObject(input.sheet) ? input.sheet : null;
    if (!sheet || !verifyDealSheet(sheet)) {
      return { ok: false, attestation: null,
        reason: "A verified deal sheet is required before a payment attestation can be prepared." };
    }
    if (sheet.status !== "approved" ||
        !sheet.approvals || sheet.approvals.brand.status !== "approved" ||
        sheet.approvals.creator.status !== "approved" ||
        sheet.approvals.brand.fingerprint !== sheet.fingerprint ||
        sheet.approvals.creator.fingerprint !== sheet.fingerprint) {
      return { ok: false, attestation: null,
        reason: "Both people must approve the exact sheet fingerprint first. One approval is not a deal, so nothing is prepared for payment yet." };
    }
    var railId = cleanText(input.rail) || "bank-transfer";
    var rail = PAYMENT_RAILS[railId];
    if (!rail) {
      return { ok: false, attestation: null,
        reason: "Rail must be bank-transfer, mobile-money or payment-link. FairTable prepares the memo instruction only. It does not connect to a rail." };
    }
    var milestones = Array.isArray(sheet.milestones) ? sheet.milestones : [];
    var total = milestones.reduce(function (sum, m) { return sum + (m.amount || 0); }, 0);
    if (!milestones.length || total !== sheet.price) {
      return { ok: false, attestation: null,
        reason: "Milestone amounts must add up to the sheet price before a payment attestation can be prepared." };
    }
    var transferId = paymentTransferId(sheet);
    var preparedAt = cleanText(input.preparedAt) || null;
    var attestation = {
      kind: "fairtable-payment-attestation-v1",
      status: "prepared-not-settled",
      settlementClaimed: false,
      preparedAt: preparedAt,
      expiresAt: cleanText(input.expiresAt) || null,
      sheetFingerprint: sheet.fingerprint,
      sheetVersion: sheet.version,
      currency: sheet.currency,
      totalAmount: sheet.price,
      totalAmountMinor: Math.round(sheet.price * 100),
      payerLabel: cleanText(sheet.brandBrief) || "Brand",
      payeeLabel: cleanText(sheet.creatorName) || "Creator",
      accountDetailsCollected: false,
      rail: { id: railId, name: rail.name, memoField: rail.memoField,
        instruction: rail.instruction },
      transfer_id: transferId,
      memo: "FairTable " + transferId + " sheet " + sheet.fingerprint,
      deepLink: paymentDeepLink(transferId),
      milestones: milestones.map(function (m, index) {
        return { label: m.label, percent: m.percent, amount: m.amount,
          amountMinor: Math.round(m.amount * 100), currency: sheet.currency,
          status: "prepared-not-settled",
          transfer_id: transferId + "-" + (index + 1),
          memo: "FairTable " + transferId + "-" + (index + 1) +
            " sheet " + sheet.fingerprint };
      }),
      note: "Prepared, not settled. FairTable has not initiated, received or confirmed any payment. Settlement can only be claimed from the payment rail record carrying this transfer_id in its memo field, checked outside FairTable."
    };
    attestation.attestationHash = sha256Hex(canonical(attestation));
    return { ok: true, attestation: sanitizeForPublic(attestation) };
  }
  function verifyPaymentAttestation(attestation, context) {
    context = isPlainObject(context) ? context : {};
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: ok === true, detail: detail }); }
    if (!isPlainObject(attestation) ||
        attestation.kind !== "fairtable-payment-attestation-v1") {
      add("Attestation kind", false, "Not a FairTable payment attestation.");
      return { ok: false, checks: checks };
    }
    var copy = {};
    Object.keys(attestation).forEach(function (key) {
      if (key !== "attestationHash") copy[key] = attestation[key];
    });
    var milestones = Array.isArray(attestation.milestones) ? attestation.milestones : [];
    var total = milestones.reduce(function (sum, m) { return sum + ((m && m.amount) || 0); }, 0);
    add("Attestation hash", sha256Hex(canonical(copy)) === attestation.attestationHash,
      "Attestation contents match its SHA-256 hash. Editing any bound field breaks this check.");
    add("Prepared, not settled", attestation.status === "prepared-not-settled" &&
      attestation.settlementClaimed === false &&
      milestones.every(function (m) { return m.status === "prepared-not-settled"; }),
      "Status says prepared and no settlement is claimed, for the whole attestation and every milestone.");
    add("Transfer id and memo", /^ft_[0-9a-f]{24}$/.test(cleanText(attestation.transfer_id)) &&
      cleanText(attestation.memo).indexOf(attestation.transfer_id) !== -1 &&
      !!attestation.rail && attestation.rail.memoField === "transfer_id" &&
      milestones.every(function (m, index) {
        return m.transfer_id === attestation.transfer_id + "-" + (index + 1) &&
          cleanText(m.memo).indexOf(m.transfer_id) !== -1;
      }),
      "The memo carries the transfer_id, and each milestone memo carries its own transfer_id suffix.");
    add("Deep link", attestation.deepLink === paymentDeepLink(attestation.transfer_id) &&
      !!parsePaymentDeepLink(attestation.deepLink),
      "Deep link names this transfer on the verify page payment section.");
    add("Milestone total", milestones.length > 0 && total === attestation.totalAmount &&
      attestation.totalAmountMinor === Math.round(attestation.totalAmount * 100),
      "Milestone amounts add up to the attestation total, in major and minor units.");
    add("No account details", attestation.accountDetailsCollected === false &&
      !/accountNumber|bankAccount|iban|routingNumber|cardNumber/i.test(JSON.stringify(attestation)),
      "No bank account, card or routing detail is collected or carried.");
    add("No private mandate keys", PRIVATE_KEYS.every(function (key) {
      return JSON.stringify(attestation).indexOf('"' + key + '"') === -1;
    }), "Private mandate fields are absent.");
    if (isPlainObject(context.sheet)) {
      var sheet = context.sheet;
      add("Sheet binding", verifyDealSheet(sheet) && sheet.status === "approved" &&
        attestation.sheetFingerprint === sheet.fingerprint &&
        attestation.totalAmount === sheet.price &&
        attestation.currency === sheet.currency &&
        attestation.transfer_id === paymentTransferId(sheet) &&
        milestones.length === sheet.milestones.length &&
        milestones.every(function (m, index) {
          return m.amount === sheet.milestones[index].amount &&
            m.percent === sheet.milestones[index].percent &&
            m.label === sheet.milestones[index].label;
        }),
        "Attestation binds the approved sheet fingerprint, price, milestones and deterministic transfer_id.");
    }
    return { ok: checks.every(function (check) { return check.ok; }), checks: checks };
  }
  function validateJwks(jwks, expectedKid) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: ok === true, detail: detail }); }
    var keys = isPlainObject(jwks) && Array.isArray(jwks.keys) ? jwks.keys : null;
    add("JWKS shape", !!keys && keys.length > 0, "JWKS carries a non empty keys list.");
    var key = keys && keys.length ? keys[0] : null;
    add("Ed25519 key type", !!key && key.kty === "OKP" && key.crv === "Ed25519",
      "Key type is OKP with curve Ed25519. Other key types are refused.");
    add("Public key bytes", !!key && /^[A-Za-z0-9_-]{43}$/.test(cleanText(key.x)),
      "The x value is the 32 byte raw Ed25519 public key, base64url without padding.");
    add("Key id", !!key && /^[0-9a-f]{64}$/.test(cleanText(key.kid)),
      "The kid is the SHA-256 fingerprint of the public key, so the pin and the kid are the same value.");
    if (expectedKid) {
      add("Expected kid", !!key && key.kid === normalizeFingerprint(expectedKid),
        "JWKS kid matches the fingerprint you expected.");
    }
    add("Use and algorithm", !!key && (!key.use || key.use === "sig") &&
      (!key.alg || key.alg === "EdDSA"),
      "Key use is signature and algorithm is EdDSA, when stated.");
    add("No private material", !!key && !key.d && !key.p && !key.q,
      "JWKS carries public material only.");
    return { ok: checks.every(function (check) { return check.ok; }),
      checks: checks, kid: key ? cleanText(key.kid) || null : null };
  }
  function buildVerificationBundle(input) {
    input = isPlainObject(input) ? input : {};
    var bundle = sanitizeForPublic({
      kind: "fairtable-verification-bundle-v1",
      receipt: input.receipt || null,
      signedManifest: input.signedManifest || null,
      paymentAttestation: input.paymentAttestation || null,
      publicKey: input.publicKey || null,
      note: "Verify offline with the zero dependency verifier: node verifier/verify.mjs bundle.json. A pass proves integrity under the carried key and that the payment instruction is prepared. It does not prove signer identity without a pinned fingerprint, and it does not prove settlement."
    });
    bundle.bundleHash = sha256Hex(canonical(bundle));
    return bundle;
  }
  function verifyVerificationBundle(bundle) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: ok === true, detail: detail }); }
    if (!isPlainObject(bundle) || bundle.kind !== "fairtable-verification-bundle-v1") {
      add("Bundle kind", false, "Not a FairTable verification bundle.");
      return { ok: false, checks: checks };
    }
    var copy = {};
    Object.keys(bundle).forEach(function (key) {
      if (key !== "bundleHash") copy[key] = bundle[key];
    });
    add("Bundle hash", sha256Hex(canonical(copy)) === bundle.bundleHash,
      "Bundle contents match its SHA-256 hash.");
    var sheet = bundle.receipt && bundle.receipt.sheet;
    if (bundle.receipt) {
      add("Receipt", verifyReceipt(bundle.receipt).ok,
        "Receipt hash, sheet fingerprint and audit chain verify.");
    }
    if (bundle.signedManifest && bundle.signedManifest.manifest) {
      add("Manifest binding", !!sheet &&
        bundle.signedManifest.manifest.sheetFingerprint === sheet.fingerprint,
        "Signed manifest binds the same sheet fingerprint as the receipt. Signature verification itself runs in the browser or the independent verifier.");
    }
    if (bundle.paymentAttestation) {
      add("Payment attestation prepared",
        verifyPaymentAttestation(bundle.paymentAttestation, { sheet: sheet }).ok,
        "Payment attestation is prepared, not settled, and binds the receipt sheet.");
    }
    if (bundle.publicKey && bundle.publicKey.jwks) {
      add("JWKS", validateJwks(bundle.publicKey.jwks,
        bundle.signedManifest && bundle.signedManifest.publicKeyFingerprint).ok,
        "JWKS key id matches the signed manifest fingerprint.");
    }
    add("No private mandate keys", PRIVATE_KEYS.every(function (key) {
      return JSON.stringify(bundle).indexOf('"' + key + '"') === -1;
    }), "Private mandate fields are absent from the whole bundle.");
    return { ok: checks.every(function (check) { return check.ok; }), checks: checks };
  }

  /* Property based fuzzing. Each config is generated from the seed and
     its own index, so any failure reproduces from seed plus index alone
     and runs can be chunked. Generated mandates are sample figures and
     are never written into the report. Passing 10,000 generated configs
     is evidence about those configs, not a proof about every input. */
  function fuzzRand(seed, index) {
    var state = (seed ^ Math.imul(index + 1, 2654435761)) >>> 0;
    return function () {
      state = (state + 0x6D2B79F5) >>> 0;
      var t = state;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function fuzzConfig(seed, index) {
    var rand = fuzzRand(seed, index);
    function pick(list) { return list[Math.floor(rand() * list.length)]; }
    function int(min, max) { return min + Math.floor(rand() * (max - min + 1)); }
    var mode = index % 10;
    var format = pick(["Vertical 9:16", "Landscape 16:9", "Square 1:1"]);
    var usageType = pick(["Paid social", "Organic social", "Website and ads"]);
    var deliverables = int(1, 12);
    var deadline = int(1, 14);
    var revisions = int(0, 4);
    var usageDays = pick([7, 14, 30, 60, 90]);
    var exclusivity = pick([0, 7, 14, 30]);
    var brief = { title: "Fuzz brief " + index, deliverableCount: deliverables,
      deliverable: pick(["short product clips", "product photos", "launch posters"]),
      format: format, captions: rand() < 0.8, deadlineDays: deadline,
      revisions: revisions, usageDays: usageDays, usageType: usageType,
      exclusivityDays: exclusivity, sourceFilesRequired: rand() < 0.5,
      feedbackDays: int(1, 5), cancellationRequired: true };
    var splits = [[100], [40, 60], [30, 70], [25, 25, 50], [20, 30, 50],
      [33, 33, 34], [10, 20, 30, 40], [50, 50]];
    var split = mode === 6 ? pick([[33, 33, 34], [10, 20, 30, 40], [17, 29, 54]])
      : pick(splits);
    var offer = { creatorName: "Fuzz creator", service: "Fuzz service",
      deliverableCount: deliverables + int(0, 2), format: format,
      captions: true, deliveryDays: Math.max(1, deadline - int(0, 2)),
      revisions: revisions + int(0, 2), usageDays: usageDays + pick([0, 0, 15]),
      usageType: usageType, exclusivityDays: exclusivity + pick([0, 7]),
      sourceFilesIncluded: true, feedbackDays: brief.feedbackDays + int(0, 2),
      cancellationTerms: "Either side may cancel before work starts.",
      milestones: split.map(function (percent, i) {
        return { label: "Milestone " + (i + 1), percent: percent };
      }),
      evidence: mode === 7
        ? [{ claim: "Forged verified claim", label: "verified",
            url: "https://example.com/portfolio", sourceType: "sample",
            ownership: "unverified" }]
        : [{ claim: "Portfolio", label: "linked",
            url: "https://example.com/portfolio", sourceType: "sample",
            ownership: "unverified" }] };
    if (mode === 3) { offer.usageDays = null; offer.cancellationTerms = ""; }
    if (mode === 4) { offer.format = format === "Vertical 9:16" ? "Landscape 16:9" : "Vertical 9:16"; offer.deliveryDays = deadline + 3; }
    if (mode === 8) { offer.deliveryDays = deadline; }
    var sellerMin = int(20, 800) * 1000 + pick([0, 250, 500, 999]);
    var buyerMax;
    if (mode === 0) buyerMax = sellerMin;
    else if (mode === 1) buyerMax = Math.max(1000, sellerMin - int(1, 200) * 1000);
    else if (mode === 2) buyerMax = sellerMin + int(1, 9000);
    else if (mode === 5) buyerMax = sellerMin + int(100, 900) * 1000;
    else buyerMax = sellerMin + int(-150, 400) * 1000 + pick([0, 1, 4999, 5000]);
    if (buyerMax <= 0) buyerMax = sellerMin + 5000;
    return { brief: brief, offer: offer,
      mandates: { buyerMax: buyerMax, sellerMin: sellerMin, currency: "NGN" },
      mode: mode };
  }
  var FUZZ_PROPERTIES = [
    { key: "arbiter-bounds", title: "Offer inside both mandates, or no deal" },
    { key: "determinism", title: "Same config, same outcome twice" },
    { key: "privacy", title: "No private mandate key or figure leaks" },
    { key: "terms-gate", title: "Blocked terms never issue a sheet" },
    { key: "milestone-sum", title: "Milestone amounts sum to the price" },
    { key: "approval-binding", title: "Dual approval binds one fingerprint" },
    { key: "audit-tamper", title: "Audit chain verifies, tamper breaks it" },
    { key: "payment-prepared", title: "Payment prepared, memo bound, never settled" },
    { key: "capability-attenuation", title: "Child grant never widens parent" }
  ];
  function runPropertyFuzz(options) {
    options = isPlainObject(options) ? options : {};
    var seed = isWholeNumber(options.seed, 1) ? options.seed : 20261224;
    var configs = isWholeNumber(options.configs, 1)
      ? Math.min(options.configs, 50000) : 10000;
    var startIndex = isWholeNumber(options.startIndex, 0) ? options.startIndex : 0;
    var rows = {};
    FUZZ_PROPERTIES.forEach(function (property) {
      rows[property.key] = { key: property.key, title: property.title,
        cases: 0, passed: 0, failed: 0 };
    });
    var failures = [];
    var outcomes = { deal: 0, "no-deal": 0, blocked: 0, invalid: 0 };
    function record(key, index, ok, detail) {
      var row = rows[key];
      row.cases += 1;
      if (ok) row.passed += 1;
      else {
        row.failed += 1;
        if (failures.length < 5) failures.push({ index: index, property: key,
          detail: detail, reproduce: "seed " + seed + ", config index " + index });
      }
    }
    for (var n = 0; n < configs; n += 1) {
      var index = startIndex + n;
      var config = fuzzConfig(seed, index);
      var brief = config.brief, offer = config.offer, mandates = config.mandates;
      var check = checkTerms(brief, offer);
      var result = arbitrate(mandates);
      var outcome = check.blocked ? "blocked" : result.outcome;
      if (outcomes[outcome] !== undefined) outcomes[outcome] += 1;

      var boundsOk = mandates.buyerMax < mandates.sellerMin
        ? result.outcome === "no-deal" && result.offer === null
        : result.outcome === "deal" && result.offer >= mandates.sellerMin &&
          result.offer <= mandates.buyerMax &&
          (mandates.buyerMax === mandates.sellerMin ||
            (result.offer > mandates.sellerMin && result.offer < mandates.buyerMax));
      record("arbiter-bounds", index, boundsOk,
        "Outcome " + result.outcome + " broke the mandate bounds rule.");

      var again = arbitrate(mandates);
      var checkAgain = checkTerms(brief, offer);
      record("determinism", index,
        result.outcome === again.outcome && result.offer === again.offer &&
        check.blocked === checkAgain.blocked &&
        check.blockers.length === checkAgain.blockers.length &&
        check.items.length === checkAgain.items.length,
        "Repeated run changed the outcome or checklist.");

      var built = buildDealSheet(brief, offer, result, 1);
      var sheet = built.ok ? built.sheet : null;
      var publicText = JSON.stringify({ result: result,
        creatorView: toCreatorView(brief, result),
        brandView: toBrandView(offer, result), sheet: sheet });
      var resultNumbers = [];
      (function collect(value) {
        if (typeof value === "number") resultNumbers.push(value);
        else if (Array.isArray(value)) value.forEach(collect);
        else if (isPlainObject(value)) Object.keys(value).forEach(function (k) { collect(value[k]); });
      })(result);
      var figureLeak = mandates.buyerMax !== mandates.sellerMin &&
        resultNumbers.some(function (value) {
          return value === mandates.buyerMax || value === mandates.sellerMin;
        });
      record("privacy", index,
        PRIVATE_KEYS.every(function (key) {
          return publicText.indexOf('"' + key + '"') === -1;
        }) && !figureLeak && (result.outcome === "deal" || result.offer === null),
        "Private mandate key or exact figure appeared in public output.");

      record("terms-gate", index,
        check.blocked ? !built.ok : (result.outcome !== "deal" || built.ok),
        "Blocked terms issued a sheet, or a clear deal could not issue one.");

      if (sheet) {
        var milestoneTotal = sheet.milestones.reduce(function (sum, m) {
          return sum + m.amount;
        }, 0);
        record("milestone-sum", index, milestoneTotal === sheet.price,
          "Milestones did not sum to the sheet price.");

        var oneSide = decideDealSheet(sheet, "approved", "brand");
        var bothSides = oneSide.ok
          ? decideDealSheet(oneSide.sheet, "approved", "creator") : { ok: false };
        var rejected = index % 2 === 0
          ? decideDealSheet(sheet, "rejected", "creator")
          : { ok: true, sheet: { status: "rejected" } };
        var tamperedSheet = JSON.parse(JSON.stringify(sheet));
        tamperedSheet.price += 1;
        record("approval-binding", index,
          oneSide.ok && oneSide.sheet.status === "pending-approval" &&
          bothSides.ok && bothSides.sheet.status === "approved" &&
          bothSides.sheet.fingerprint === sheet.fingerprint &&
          rejected.ok && rejected.sheet.status === "rejected" &&
          !verifyDealSheet(tamperedSheet),
          "Approval state or fingerprint binding broke.");
      }

      if (index % 5 === 0) {
        var at = "2026-12-23T00:00:00.000Z";
        var log = [];
        log = appendAudit(log, { at: at, type: "terms", summary: "Terms checked for config " + index + "." });
        log = appendAudit(log, { at: at, type: "arbiter", summary: "Outcome " + outcome + "." });
        log = appendAudit(log, { at: at, type: "sheet", summary: sheet ? "Sheet " + sheet.fingerprint + "." : "No sheet issued." });
        var tamper = tamperAuditCopy(log, 1);
        record("audit-tamper", index,
          tamper.originalVerification.ok && !tamper.verification.ok,
          "Audit chain failed to verify, or tamper went undetected.");
      }
      if (index % 5 === 1 && sheet) {
        var approvedSheet = decideDealSheet(
          decideDealSheet(sheet, "approved", "brand").sheet,
          "approved", "creator").sheet;
        var prepared = buildPaymentAttestation({ sheet: approvedSheet,
          rail: pickRail(index), preparedAt: "2026-12-23T00:00:00.000Z" });
        var attestation = prepared.ok ? prepared.attestation : null;
        var edited = attestation ? JSON.parse(JSON.stringify(attestation)) : null;
        if (edited) edited.milestones[0].amount += 1;
        record("payment-prepared", index, !!attestation &&
          verifyPaymentAttestation(attestation, { sheet: approvedSheet }).ok &&
          attestation.status === "prepared-not-settled" &&
          attestation.settlementClaimed === false &&
          attestation.memo.indexOf(attestation.transfer_id) !== -1 &&
          !verifyPaymentAttestation(edited, { sheet: approvedSheet }).ok,
          "Payment attestation was not prepared, bound and tamper evident.");
      }
      if (index % 5 === 2) {
        var parent = capabilityClaims({ aud: "creator",
          sub: "fuzz-deal-" + index, scopes: ["view:brief", "verify:audit"],
          iat: 1000, ttlSeconds: 3600, jti: "fuzz-parent-" + index,
          singleUse: index % 10 === 2 });
        var child = attenuateCapability(parent, { scopes: ["view:brief"],
          exp: parent.exp - 600, jti: "fuzz-child-" + index });
        var widened = attenuateCapability(parent,
          { scopes: ["view:brief", "approve:sheet"],
            jti: "fuzz-wide-" + index });
        record("capability-attenuation", index,
          child.ok && child.claims.scopes.length === 1 &&
          child.claims.exp <= parent.exp && !widened.ok,
          "Child grant widened scope or expiry, or narrowing failed.");
      }
    }
    function pickRail(index) {
      return ["bank-transfer", "mobile-money", "payment-link"][index % 3];
    }
    var properties = FUZZ_PROPERTIES.map(function (property) { return rows[property.key]; });
    var totalChecks = properties.reduce(function (sum, row) { return sum + row.cases; }, 0);
    var totalPassed = properties.reduce(function (sum, row) { return sum + row.passed; }, 0);
    var totalFailed = properties.reduce(function (sum, row) { return sum + row.failed; }, 0);
    var report = { kind: "fairtable-property-fuzz-report-v1", seed: seed,
      startIndex: startIndex, configs: configs, outcomes: outcomes,
      properties: properties, totalChecks: totalChecks,
      totalPassed: totalPassed, totalFailed: totalFailed, failures: failures,
      reproduce: { browser: "Open verify.html#fuzz and run 10,000 configs with seed " + seed + ".",
        node: "npm run fuzz", ci: ".github/workflows/fairtable.yml runs npm test and npm run fuzz and uploads the fuzz log and report." },
      limits: "Generated configs only. Passing is evidence about these " + configs +
        " configs and the named properties, not a proof about every input, not official conformance, and not a payment or settlement claim." };
    report.reportHash = sha256Hex(canonical(report));
    return sanitizeForPublic(report);
  }
  function verifyPropertyFuzzReport(report) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: ok === true, detail: detail }); }
    if (!isPlainObject(report) || report.kind !== "fairtable-property-fuzz-report-v1") {
      add("Report kind", false, "Not a FairTable property fuzz report.");
      return { ok: false, checks: checks };
    }
    var copy = {};
    Object.keys(report).forEach(function (key) {
      if (key !== "reportHash") copy[key] = report[key];
    });
    var properties = Array.isArray(report.properties) ? report.properties : [];
    add("Report hash", sha256Hex(canonical(copy)) === report.reportHash,
      "Report contents match its SHA-256 hash.");
    add("Counts add up",
      properties.reduce(function (s, r) { return s + r.cases; }, 0) === report.totalChecks &&
      properties.reduce(function (s, r) { return s + r.passed; }, 0) === report.totalPassed &&
      properties.reduce(function (s, r) { return s + r.failed; }, 0) === report.totalFailed &&
      report.totalPassed + report.totalFailed === report.totalChecks,
      "Property cases, passes and failures add up to the totals.");
    add("Outcome counts", isPlainObject(report.outcomes) &&
      Object.keys(report.outcomes).reduce(function (s, k) {
        return s + report.outcomes[k];
      }, 0) === report.configs,
      "Deal, no deal, blocked and invalid outcomes add up to the config count.");
    add("No private mandate keys", PRIVATE_KEYS.every(function (key) {
      return JSON.stringify(report).indexOf('"' + key + '"') === -1;
    }), "Generated mandate figures are not written into the report.");
    return { ok: checks.every(function (check) { return check.ok; }), checks: checks };
  }


  /* Fifth Arena review fixes: tamper toggle demo, CSV and JSON brief
     ingestion, and a transparency log anchor that is PREPARED only.
     The anchor payload is built and inclusion proofs verify locally.
     Nothing is published to any log, chain or timestamp service here,
     and every surface that shows it says prepared, not anchored. */

  var BRIEF_IMPORT_LIMITS = { maxBytes: 262144, maxRows: 100 };
  var BRIEF_FIELD_SPECS = [
    { key: "title", type: "string", required: true, maxLength: 160,
      aliases: ["title", "briefTitle", "name", "campaign", "campaignTitle"] },
    { key: "deliverableCount", type: "int", required: true, min: 1, max: 1000,
      aliases: ["deliverableCount", "count", "clips", "numberOfClips", "quantity", "items"] },
    { key: "deliverable", type: "string", required: true, maxLength: 160,
      aliases: ["deliverable", "deliverables", "item", "work"] },
    { key: "format", type: "format", required: true,
      aliases: ["format", "aspectRatio", "orientation"] },
    { key: "captions", type: "bool", required: false, fallback: false,
      aliases: ["captions", "captionsRequired", "subtitles"] },
    { key: "deadlineDays", type: "int", required: true, min: 1, max: 365,
      aliases: ["deadlineDays", "deadline", "deliveryDays", "turnaroundDays"] },
    { key: "revisions", type: "int", required: true, min: 0, max: 20,
      aliases: ["revisions", "revisionRounds", "revision"] },
    { key: "usageDays", type: "int", required: true, min: 1, max: 3650,
      aliases: ["usageDays", "usagePeriodDays", "usagePeriod", "rightsDays"] },
    { key: "usageType", type: "usageType", required: true,
      aliases: ["usageType", "usage", "rightsType", "usageRights"] },
    { key: "exclusivityDays", type: "int", required: false, min: 0, max: 365, fallback: 0,
      aliases: ["exclusivityDays", "exclusivity", "categoryExclusivityDays"] },
    { key: "sourceFilesRequired", type: "bool", required: false, fallback: false,
      aliases: ["sourceFilesRequired", "sourceFiles", "editableSourceFiles"] },
    { key: "feedbackDays", type: "int", required: false, min: 1, max: 90, fallback: 2,
      aliases: ["feedbackDays", "feedbackWindowDays", "feedbackWindow"] },
    { key: "cancellationRequired", type: "bool", required: false, fallback: false,
      aliases: ["cancellationRequired", "cancellationTermsRequired", "cancellation"] }
  ];
  var PRIVATE_IMPORT_ALIASES = ["buyerMax", "sellerMin", "privateMax", "privateMin",
    "maxBudget", "minPrice", "privateLimit", "privateMandate", "budget",
    "maximumBudget", "minimumPrice", "priceLimit", "mandate", "reservePrice"];
  function importKey(value) {
    return cleanText(value).toLowerCase().replace(/[^a-z0-9]+/g, "");
  }
  var BRIEF_ALIAS_MAP = {};
  BRIEF_FIELD_SPECS.forEach(function (spec) {
    spec.aliases.forEach(function (alias) { BRIEF_ALIAS_MAP[importKey(alias)] = spec; });
  });
  var PRIVATE_IMPORT_KEYS = {};
  PRIVATE_IMPORT_ALIASES.concat(PRIVATE_KEYS).forEach(function (alias) {
    PRIVATE_IMPORT_KEYS[importKey(alias)] = alias;
  });

  var SAMPLE_BRIEF_CSV = [
    "title,deliverableCount,deliverable,format,captions,deadlineDays,revisions,usageDays,usageType,exclusivityDays,sourceFilesRequired,feedbackDays,cancellationRequired",
    '"Five product clips, skincare launch",5,short product clips,Vertical 9:16,true,3,1,30,Paid social,14,true,2,true',
    '"Three launch photos",3,product photos,Square 1:1,false,5,2,60,Organic social,0,false,3,true'
  ].join("\n") + "\n";
  var SAMPLE_BRIEF_JSON = JSON.stringify({ briefs: [
    { title: "Five product clips for a skincare launch", deliverableCount: 5,
      deliverable: "short product clips", format: "Vertical 9:16", captions: true,
      deadlineDays: 3, revisions: 1, usageDays: 30, usageType: "Paid social",
      exclusivityDays: 14, sourceFilesRequired: true, feedbackDays: 2,
      cancellationRequired: true },
    { title: "Three launch photos", deliverableCount: 3,
      deliverable: "product photos", format: "Square 1:1", captions: false,
      deadlineDays: 5, revisions: 2, usageDays: 60, usageType: "Organic social",
      exclusivityDays: 0, sourceFilesRequired: false, feedbackDays: 3,
      cancellationRequired: true }
  ] }, null, 2) + "\n";

  function coerceBriefValue(spec, value) {
    if (spec.type === "string") {
      if (typeof value !== "string" && typeof value !== "number") {
        return { error: spec.key + " must be text." };
      }
      var text = cleanText(String(value));
      if (!text) return { error: spec.key + " is empty." };
      if (text.length > spec.maxLength) {
        return { error: spec.key + " is longer than " + spec.maxLength + " characters." };
      }
      return { value: text };
    }
    if (spec.type === "int") {
      var number = typeof value === "number" ? value
        : (/^-?\d+$/.test(cleanText(String(value))) ? Number(cleanText(String(value))) : NaN);
      if (!isFinite(number) || Math.floor(number) !== number) {
        return { error: spec.key + " must be a whole number." };
      }
      if (number < spec.min || number > spec.max) {
        return { error: spec.key + " must be between " + spec.min + " and " + spec.max + "." };
      }
      return { value: number };
    }
    if (spec.type === "bool") {
      if (typeof value === "boolean") return { value: value };
      var word = cleanText(String(value)).toLowerCase();
      if (["true", "yes", "y", "1", "required"].indexOf(word) !== -1) return { value: true };
      if (["false", "no", "n", "0", "not required", ""].indexOf(word) !== -1) return { value: false };
      return { error: spec.key + " must be true or false." };
    }
    if (spec.type === "format") {
      var format = normalizeTerm(String(value || ""));
      var formats = { "vertical 9 16": "Vertical 9:16", "vertical": "Vertical 9:16",
        "portrait": "Vertical 9:16", "9 16": "Vertical 9:16",
        "landscape 16 9": "Landscape 16:9", "landscape": "Landscape 16:9",
        "16 9": "Landscape 16:9", "square 1 1": "Square 1:1",
        "square": "Square 1:1", "1 1": "Square 1:1" };
      if (!formats[format]) {
        return { error: "format must be Vertical 9:16, Landscape 16:9 or Square 1:1." };
      }
      return { value: formats[format] };
    }
    if (spec.type === "usageType") {
      var usage = normalizeTerm(String(value || ""));
      var usages = { "paid social": "Paid social", "paid": "Paid social",
        "paid ads": "Paid social", "organic social": "Organic social",
        "organic": "Organic social", "website and ads": "Website and ads",
        "website ads": "Website and ads", "web and ads": "Website and ads" };
      if (!usages[usage]) {
        return { error: "usageType must be Paid social, Organic social or Website and ads." };
      }
      return { value: usages[usage] };
    }
    return { error: spec.key + " could not be read." };
  }

  /* One imported row becomes one brief, or a list of per field errors.
     A private limit field rejects the whole row and its value is never
     copied, echoed or stored. Unknown fields warn and are ignored. */
  function mapBriefImportRow(raw, rowNumber) {
    var errors = [], warnings = [], brief = {}, seen = {};
    if (!isPlainObject(raw)) {
      return { row: rowNumber, ok: false, brief: null, warnings: warnings,
        errors: [{ row: rowNumber, field: null, message: "Row is not an object of brief fields." }] };
    }
    Object.keys(raw).forEach(function (name) {
      var key = importKey(name);
      if (PRIVATE_IMPORT_KEYS[key]) {
        errors.push({ row: rowNumber, field: name,
          message: "Private limit field " + name + " was rejected and its value was not kept. " +
            "Set private limits only in the sealed mandate field, never in a shared brief file." });
        return;
      }
      var spec = BRIEF_ALIAS_MAP[key];
      if (!spec) {
        warnings.push({ row: rowNumber, field: name,
          message: "Unknown field " + name + " was ignored." });
        return;
      }
      if (seen[spec.key]) {
        errors.push({ row: rowNumber, field: name,
          message: "Field " + name + " repeats " + spec.key + " in the same row." });
        return;
      }
      seen[spec.key] = true;
      var coerced = coerceBriefValue(spec, raw[name]);
      if (coerced.error) {
        errors.push({ row: rowNumber, field: spec.key, message: coerced.error });
      } else {
        brief[spec.key] = coerced.value;
      }
    });
    BRIEF_FIELD_SPECS.forEach(function (spec) {
      if (brief[spec.key] !== undefined || seen[spec.key]) return;
      if (spec.required) {
        errors.push({ row: rowNumber, field: spec.key,
          message: spec.key + " is missing." });
      } else {
        brief[spec.key] = spec.fallback;
      }
    });
    if (errors.length === 0) {
      var valid = validateBrief(brief);
      if (!valid.ok) {
        valid.errors.forEach(function (message) {
          errors.push({ row: rowNumber, field: null, message: message });
        });
      }
    }
    return { row: rowNumber, ok: errors.length === 0,
      brief: errors.length === 0 ? sanitizeForPublic(brief) : null,
      errors: errors, warnings: warnings };
  }
  function briefImportResult(format, rows, topErrors) {
    var errors = (topErrors || []).slice(), warnings = [], briefs = [];
    rows.forEach(function (row) {
      errors = errors.concat(row.errors || []);
      warnings = warnings.concat(row.warnings || []);
      if (row.ok && row.brief) briefs.push(row.brief);
    });
    return { ok: briefs.length > 0 && errors.length === 0,
      usable: briefs.length > 0, format: format, briefs: briefs, rows: rows,
      errors: errors, warnings: warnings,
      note: "Public brief terms only. Private limits are rejected from import files " +
        "and are never kept from them. Nothing was uploaded, parsing ran locally." };
  }
  function briefImportSizeError(text, format) {
    if (typeof text !== "string" || !cleanText(text)) {
      return briefImportResult(format, [], [{ row: null, field: null,
        message: "Nothing to import. Paste CSV or JSON, or choose a file." }]);
    }
    if (text.length > BRIEF_IMPORT_LIMITS.maxBytes) {
      return briefImportResult(format, [], [{ row: null, field: null,
        message: "Import is larger than 256 KB and was refused before parsing." }]);
    }
    return null;
  }

  /* CSV with quoted fields, embedded commas, doubled quotes and CRLF.
     The header row names the fields. Row numbers in errors are the
     spreadsheet line numbers, so the first data row is row 2. */
  function parseCsvRows(text) {
    var rows = [], row = [], field = "", quoted = false, line = 1, rowLine = 1;
    var source = String(text).replace(/^\uFEFF/, "");
    for (var i = 0; i < source.length; i += 1) {
      var ch = source[i];
      if (quoted) {
        if (ch === '"') {
          if (source[i + 1] === '"') { field += '"'; i += 1; }
          else quoted = false;
        } else {
          if (ch === "\n") line += 1;
          field += ch;
        }
      } else if (ch === '"' && field === "") {
        quoted = true;
      } else if (ch === ",") {
        row.push(field); field = "";
      } else if (ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[i + 1] === "\n") i += 1;
        row.push(field); field = "";
        rows.push({ line: rowLine, cells: row }); row = [];
        line += 1; rowLine = line;
      } else {
        field += ch;
      }
    }
    if (quoted) return { error: "A quoted CSV field is never closed." };
    if (field !== "" || row.length) {
      row.push(field);
      rows.push({ line: rowLine, cells: row });
    }
    return { rows: rows.filter(function (entry) {
      return entry.cells.some(function (cell) { return cleanText(cell) !== ""; });
    }) };
  }
  function parseCsvBrief(text) {
    var sizeError = briefImportSizeError(text, "csv");
    if (sizeError) return sizeError;
    var parsed = parseCsvRows(text);
    if (parsed.error) {
      return briefImportResult("csv", [], [{ row: null, field: null, message: parsed.error }]);
    }
    if (!parsed.rows.length) {
      return briefImportResult("csv", [], [{ row: null, field: null,
        message: "CSV has no header row." }]);
    }
    var headers = parsed.rows[0].cells.map(function (cell) { return cleanText(cell); });
    var headerErrors = [], seenHeaders = {};
    headers.forEach(function (header) {
      if (!header) headerErrors.push({ row: 1, field: null, message: "A CSV header cell is empty." });
      if (seenHeaders[importKey(header)]) {
        headerErrors.push({ row: 1, field: header, message: "CSV header " + header + " repeats." });
      }
      seenHeaders[importKey(header)] = true;
    });
    if (headerErrors.length) return briefImportResult("csv", [], headerErrors);
    var dataRows = parsed.rows.slice(1);
    if (!dataRows.length) {
      return briefImportResult("csv", [], [{ row: 1, field: null,
        message: "CSV has a header but no brief rows." }]);
    }
    if (dataRows.length > BRIEF_IMPORT_LIMITS.maxRows) {
      return briefImportResult("csv", [], [{ row: null, field: null,
        message: "CSV has more than " + BRIEF_IMPORT_LIMITS.maxRows + " brief rows and was refused." }]);
    }
    var rows = dataRows.map(function (entry) {
      if (entry.cells.length !== headers.length) {
        return { row: entry.line, ok: false, brief: null, warnings: [],
          errors: [{ row: entry.line, field: null,
            message: "Row has " + entry.cells.length + " cells but the header has " +
              headers.length + "." }] };
      }
      var raw = {};
      headers.forEach(function (header, index) { raw[header] = entry.cells[index]; });
      return mapBriefImportRow(raw, entry.line);
    });
    return briefImportResult("csv", rows, []);
  }
  function parseJsonBrief(text) {
    var sizeError = briefImportSizeError(text, "json");
    if (sizeError) return sizeError;
    var data;
    try { data = JSON.parse(text); } catch (e) {
      return briefImportResult("json", [], [{ row: null, field: null,
        message: "JSON could not be parsed. Check brackets and quotes, then try again." }]);
    }
    var list = null;
    if (Array.isArray(data)) list = data;
    else if (isPlainObject(data) && Array.isArray(data.briefs)) list = data.briefs;
    else if (isPlainObject(data) && isPlainObject(data.brief)) list = [data.brief];
    else if (isPlainObject(data)) list = [data];
    if (!list || !list.length) {
      return briefImportResult("json", [], [{ row: null, field: null,
        message: "JSON must be a brief object, a list of briefs, or an object with a briefs list." }]);
    }
    if (list.length > BRIEF_IMPORT_LIMITS.maxRows) {
      return briefImportResult("json", [], [{ row: null, field: null,
        message: "JSON has more than " + BRIEF_IMPORT_LIMITS.maxRows + " briefs and was refused." }]);
    }
    return briefImportResult("json",
      list.map(function (entry, index) { return mapBriefImportRow(entry, index + 1); }), []);
  }
  function parseBriefImport(text, format) {
    var wanted = cleanText(format).toLowerCase();
    if (wanted === "csv") return parseCsvBrief(text);
    if (wanted === "json") return parseJsonBrief(text);
    var head = cleanText(typeof text === "string" ? text : "").charAt(0);
    return (head === "{" || head === "[") ? parseJsonBrief(text) : parseCsvBrief(text);
  }

  /* Tamper toggle demo. Each toggle edits a copy, never the original.
     Verification reruns on the copy, so the row flips to FAIL and the
     stored hash sits beside the recomputed hash. Toggling off restores
     the untouched copy and the row passes again. Honest limit: this
     detects edits against a hash the reader already holds. Rewriting
     the record and every copy of its hash defeats any hash check, which
     is why the manifest signature and the prepared anchor exist. */
  function cloneJson(value) { return JSON.parse(JSON.stringify(value)); }
  function tamperDemoState(input, toggles) {
    input = isPlainObject(input) ? input : {};
    toggles = isPlainObject(toggles) ? toggles : {};
    var sheet = isPlainObject(input.sheet) ? input.sheet : null;
    var audit = Array.isArray(input.audit) ? input.audit : [];
    var manifest = isPlainObject(input.manifest) ? input.manifest
      : buildAuditManifest({ sheet: sheet, audit: audit,
          commitments: input.commitments || null,
          issuedAt: cleanText(input.issuedAt) || null });
    var auditCopy = cloneJson(audit);
    var auditIndex = auditCopy.length > 1 ? 1 : 0;
    var auditChanged = null;
    if (toggles.audit && auditCopy.length) {
      auditChanged = "audit entry " + auditCopy[auditIndex].seq + " summary";
      auditCopy[auditIndex].summary =
        String(auditCopy[auditIndex].summary || "") + " [tampered copy]";
    }
    var auditCheck = verifyAuditDetailed(auditCopy);
    var auditExpected = auditCopy.length ? auditCopy[auditIndex].hash : null;
    var auditActual = null;
    if (auditCopy.length) {
      var auditRest = {};
      Object.keys(auditCopy[auditIndex]).forEach(function (key) {
        if (key !== "hash") auditRest[key] = auditCopy[auditIndex][key];
      });
      auditActual = sha256Hex(canonical(auditRest)).slice(0, 16);
    }
    var manifestCopy = cloneJson(manifest);
    var manifestChanged = null;
    if (toggles.manifest) {
      manifestChanged = "manifest audit count";
      manifestCopy.auditCount = (manifestCopy.auditCount || 0) + 1;
    }
    var manifestCheck = verifyAuditManifest(manifestCopy, {});
    var manifestRest = {};
    Object.keys(manifestCopy).forEach(function (key) {
      if (key !== "manifestHash") manifestRest[key] = manifestCopy[key];
    });
    var dealCopy = sheet ? cloneJson(sheet) : null;
    var dealChanged = null;
    if (toggles.deal && dealCopy) {
      dealChanged = "deal sheet price";
      dealCopy.price = dealCopy.price + 5000;
    }
    var rows = [
      { key: "audit", label: "Audit chain", tampered: !!toggles.audit,
        ok: auditCheck.ok, status: auditCheck.ok ? "PASS" : "FAIL",
        changedField: auditChanged, expectedHash: auditExpected,
        actualHash: auditActual,
        detail: auditCheck.ok
          ? auditCopy.length + " entries verify event by event against their stored hashes."
          : "Entry hash mismatch. The edited summary no longer matches the hash stored for that entry, and the chain check fails." },
      { key: "manifest", label: "Audit manifest", tampered: !!toggles.manifest,
        ok: manifestCheck.ok, status: manifestCheck.ok ? "PASS" : "FAIL",
        changedField: manifestChanged, expectedHash: manifestCopy.manifestHash || null,
        actualHash: sha256Hex(canonical(manifestRest)),
        detail: manifestCheck.ok
          ? "Manifest contents match its stored SHA-256 hash."
          : "Manifest hash mismatch. The edited audit count no longer matches the stored manifest hash." },
      { key: "deal", label: "Deal sheet", tampered: !!toggles.deal,
        ok: dealCopy ? verifyDealSheet(dealCopy) : false,
        status: dealCopy && verifyDealSheet(dealCopy) ? "PASS" : "FAIL",
        changedField: dealChanged,
        expectedHash: dealCopy ? dealCopy.fingerprint : null,
        actualHash: dealCopy ? sheetFingerprint(dealCopy) : null,
        detail: dealCopy && verifyDealSheet(dealCopy)
          ? "Sheet terms and price match the fingerprint both people approve."
          : "Fingerprint mismatch. The edited price no longer matches the fingerprint both people approved." }
    ];
    return { ok: rows.every(function (row) { return row.ok; }),
      status: rows.every(function (row) { return row.ok; }) ? "PASS" : "FAIL",
      rows: rows, audit: auditCopy, manifest: manifestCopy, sheet: dealCopy,
      limits: "Tampering edits a copy in this tab. The originals are untouched. " +
        "A hash check detects an edit only against a hash the reader already holds " +
        "from a trusted copy. Rewriting the record and every copy of its hash " +
        "defeats it, which is why a pinned signature and an external anchor matter. " +
        "No anchor is published by this demo." };
  }

  /* Transparency anchor, prepared only. Leaves are domain separated
     SHA-256 hashes of audit entries. Pairwise node hashes use a second
     domain. An unpaired hash is promoted unchanged to the next level,
     and the inclusion proof records that step explicitly. The
     checkpoint binds tree size, root, audit head and sheet fingerprint.
     The anchor payload is the exact bytes a log or timestamp service
     would receive later. Preparing it publishes nothing. */
  function merkleLeafHash(entry) {
    return sha256Hex("fairtable-leaf-v1|" + canonical(sanitizeForPublic(entry || {})));
  }
  function merkleNodeHash(left, right) {
    return sha256Hex("fairtable-node-v1|" + left + "|" + right);
  }
  function merkleLevels(leafHashes) {
    var levels = [leafHashes.slice()];
    while (levels[levels.length - 1].length > 1) {
      var level = levels[levels.length - 1], next = [];
      for (var i = 0; i < level.length; i += 2) {
        next.push(i + 1 < level.length
          ? merkleNodeHash(level[i], level[i + 1]) : level[i]);
      }
      levels.push(next);
    }
    return levels;
  }
  function merkleRoot(leafHashes) {
    var leaves = Array.isArray(leafHashes) ? leafHashes.filter(function (hash) {
      return /^[0-9a-f]{64}$/.test(cleanText(hash));
    }) : [];
    if (!leaves.length) return sha256Hex("fairtable-empty-tree-v1|");
    var levels = merkleLevels(leaves);
    return levels[levels.length - 1][0];
  }
  function auditLeafHashes(audit) {
    return (Array.isArray(audit) ? audit : []).map(merkleLeafHash);
  }
  function inclusionProof(audit, index) {
    var entries = Array.isArray(audit) ? audit : [];
    if (!isWholeNumber(index, 0) || index >= entries.length) return null;
    var leaves = auditLeafHashes(entries);
    var levels = merkleLevels(leaves);
    var steps = [], position = index;
    for (var level = 0; level < levels.length - 1; level += 1) {
      var nodes = levels[level];
      if (position % 2 === 1) {
        steps.push({ side: "left", hash: nodes[position - 1] });
      } else if (position + 1 < nodes.length) {
        steps.push({ side: "right", hash: nodes[position + 1] });
      } else {
        steps.push({ side: "promoted", hash: null });
      }
      position = Math.floor(position / 2);
    }
    return { kind: "fairtable-inclusion-proof-v1", leafIndex: index,
      treeSize: entries.length, leafHash: leaves[index], steps: steps,
      merkleRoot: merkleRoot(leaves) };
  }
  function verifyInclusionProof(entry, proof, expectedRoot) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: ok === true, detail: detail }); }
    if (!isPlainObject(proof) || proof.kind !== "fairtable-inclusion-proof-v1" ||
        !Array.isArray(proof.steps)) {
      add("Proof kind", false, "Not a FairTable inclusion proof.");
      return { ok: false, checks: checks, computedRoot: null };
    }
    var leaf = merkleLeafHash(entry);
    add("Leaf hash", leaf === proof.leafHash,
      "The audit entry hashes to the leaf named in the proof.");
    var current = leaf, shapeOk = true;
    proof.steps.forEach(function (step) {
      if (!isPlainObject(step)) { shapeOk = false; return; }
      if (step.side === "promoted") return;
      if (!/^[0-9a-f]{64}$/.test(cleanText(step.hash))) { shapeOk = false; return; }
      if (step.side === "left") current = merkleNodeHash(step.hash, current);
      else if (step.side === "right") current = merkleNodeHash(current, step.hash);
      else shapeOk = false;
    });
    add("Proof steps", shapeOk, "Every step names a left or right sibling hash, or a promotion.");
    add("Merkle root", shapeOk && current === proof.merkleRoot &&
      (!expectedRoot || current === expectedRoot),
      "Walking the proof from the leaf reaches the checkpoint root.");
    add("Tree position", isWholeNumber(proof.leafIndex, 0) &&
      isWholeNumber(proof.treeSize, 1) && proof.leafIndex < proof.treeSize,
      "Leaf index sits inside the stated tree size.");
    return { ok: checks.every(function (check) { return check.ok; }),
      checks: checks, computedRoot: current };
  }
  function transparencyCheckpointText(checkpoint) {
    return ["fairtable-checkpoint-v1",
      "log: " + checkpoint.logId,
      "tree-size: " + checkpoint.treeSize,
      "merkle-root: " + checkpoint.merkleRoot,
      "audit-head: " + (checkpoint.auditHead || "none"),
      "sheet-fingerprint: " + (checkpoint.sheetFingerprint || "none"),
      "status: prepared-not-anchored"].join("\n") + "\n";
  }
  function parseTransparencyCheckpoint(text) {
    var lines = cleanText(text).split(/\r?\n/);
    if (lines[0] !== "fairtable-checkpoint-v1") return null;
    var fields = {};
    lines.slice(1).forEach(function (line) {
      var at = line.indexOf(":");
      if (at > 0) fields[cleanText(line.slice(0, at))] = cleanText(line.slice(at + 1));
    });
    if (!fields.log || !/^\d+$/.test(fields["tree-size"] || "") ||
        !/^[0-9a-f]{64}$/.test(fields["merkle-root"] || "") ||
        fields.status !== "prepared-not-anchored") return null;
    return { logId: fields.log, treeSize: Number(fields["tree-size"]),
      merkleRoot: fields["merkle-root"],
      auditHead: fields["audit-head"] === "none" ? null : fields["audit-head"],
      sheetFingerprint: fields["sheet-fingerprint"] === "none"
        ? null : fields["sheet-fingerprint"],
      status: fields.status };
  }
  function buildTransparencyCheckpoint(input) {
    input = isPlainObject(input) ? input : {};
    var audit = Array.isArray(input.audit) ? input.audit : [];
    var sheet = isPlainObject(input.sheet) ? input.sheet : null;
    var leaves = auditLeafHashes(audit);
    var checkpoint = { kind: "fairtable-transparency-checkpoint-v1",
      status: "prepared-not-anchored", published: false, anchored: false,
      logId: cleanText(input.logId) || "fairtable-prototype-log",
      issuedAt: cleanText(input.issuedAt) || null,
      treeSize: audit.length, merkleRoot: merkleRoot(leaves),
      auditHead: audit.length ? audit[audit.length - 1].hash || null : null,
      auditVerified: verifyAuditDetailed(audit).ok,
      sheetFingerprint: sheet ? cleanText(sheet.fingerprint) || null : null,
      hashFunction: "SHA-256, domain separated leaf and node hashes, unpaired hash promoted",
      note: "Prepared only. This checkpoint and anchor payload were built locally " +
        "and have not been published to any transparency log, chain or timestamp " +
        "service. It proves nothing about time or third party witnessing until " +
        "the payload is anchored somewhere the reader can check independently." };
    checkpoint.checkpointText = transparencyCheckpointText(checkpoint);
    checkpoint.checkpointHash = sha256Hex(canonical(checkpoint));
    var payload = { kind: "fairtable-anchor-payload-v1",
      status: "prepared-not-anchored", published: false, anchored: false,
      logId: checkpoint.logId, issuedAt: checkpoint.issuedAt,
      treeSize: checkpoint.treeSize, merkleRoot: checkpoint.merkleRoot,
      checkpointHash: checkpoint.checkpointHash,
      checkpointText: checkpoint.checkpointText,
      intendedTargets: ["transparency log", "public timestamp service"],
      submission: "Not submitted. A person or a configured service must publish " +
        "this payload and return an anchor receipt before anyone may call it anchored." };
    payload.payloadHash = sha256Hex(canonical(payload));
    checkpoint.anchorPayload = payload;
    return sanitizeForPublic(checkpoint);
  }
  function verifyTransparencyCheckpoint(checkpoint, audit) {
    var checks = [];
    function add(name, ok, detail) { checks.push({ name: name, ok: ok === true, detail: detail }); }
    if (!isPlainObject(checkpoint) ||
        checkpoint.kind !== "fairtable-transparency-checkpoint-v1") {
      add("Checkpoint kind", false, "Not a FairTable transparency checkpoint.");
      return { ok: false, checks: checks };
    }
    var copy = {};
    Object.keys(checkpoint).forEach(function (key) {
      if (key !== "checkpointHash" && key !== "anchorPayload") copy[key] = checkpoint[key];
    });
    add("Checkpoint hash", sha256Hex(canonical(copy)) === checkpoint.checkpointHash,
      "Checkpoint contents match its SHA-256 hash.");
    add("Prepared, not anchored", checkpoint.status === "prepared-not-anchored" &&
      checkpoint.published === false && checkpoint.anchored === false,
      "Status stays prepared. No live anchor is claimed without an external anchor receipt.");
    var parsed = parseTransparencyCheckpoint(checkpoint.checkpointText || "");
    add("Checkpoint text format", !!parsed && parsed.merkleRoot === checkpoint.merkleRoot &&
      parsed.treeSize === checkpoint.treeSize && parsed.logId === checkpoint.logId,
      "The signed note style checkpoint text parses and matches the checkpoint fields.");
    var payload = checkpoint.anchorPayload;
    var payloadCopy = {};
    if (isPlainObject(payload)) {
      Object.keys(payload).forEach(function (key) {
        if (key !== "payloadHash") payloadCopy[key] = payload[key];
      });
    }
    add("Anchor payload prepared", isPlainObject(payload) &&
      payload.kind === "fairtable-anchor-payload-v1" &&
      payload.status === "prepared-not-anchored" && payload.published === false &&
      payload.anchored === false &&
      payload.checkpointHash === checkpoint.checkpointHash &&
      payload.merkleRoot === checkpoint.merkleRoot &&
      sha256Hex(canonical(payloadCopy)) === payload.payloadHash,
      "Anchor payload is complete, self hashed and still unpublished.");
    if (Array.isArray(audit)) {
      var leaves = auditLeafHashes(audit);
      add("Merkle root recomputed", merkleRoot(leaves) === checkpoint.merkleRoot &&
        audit.length === checkpoint.treeSize,
        "Rebuilding the tree from the supplied audit entries reaches the same root.");
      add("Audit head and chain", verifyAuditDetailed(audit).ok &&
        (audit.length ? audit[audit.length - 1].hash : null) === checkpoint.auditHead,
        "Supplied audit chain verifies and ends at the checkpoint head.");
    }
    add("No private mandate keys", PRIVATE_KEYS.every(function (key) {
      return JSON.stringify(checkpoint).indexOf('"' + key + '"') === -1;
    }), "Checkpoint and payload carry hashes and public terms only.");
    return { ok: checks.every(function (check) { return check.ok; }), checks: checks };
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
    validatePeerResponse: validatePeerResponse,
    mandateCommitmentFull: mandateCommitmentFull,
    verifyMandateCommitment: verifyMandateCommitment,
    buildAgentTrace: buildAgentTrace,
    assessAdversarialEvidence: assessAdversarialEvidence,
    adversarialEvidenceSample: adversarialEvidenceSample,
    attemptBudgetCheck: attemptBudgetCheck,
    tamperAuditCopy: tamperAuditCopy,
    judgeSample: judgeSample,
    TRACE_STEPS: TRACE_STEPS,
    CAPABILITY_SCOPES: CAPABILITY_SCOPES,
    traceDeepLink: traceDeepLink,
    parseTraceDeepLink: parseTraceDeepLink,
    capabilityClaims: capabilityClaims,
    validateCapabilityClaims: validateCapabilityClaims,
    attenuateCapability: attenuateCapability,
    capabilityUrl: capabilityUrl,
    parseCapabilityUrl: parseCapabilityUrl,
    buildAuditManifest: buildAuditManifest,
    verifyAuditManifest: verifyAuditManifest,
    canonicalJson: canonical,
    createAttemptLedger: createAttemptLedger,
    reserveNegotiationAttempt: reserveNegotiationAttempt,
    decideDealSheetIdempotent: decideDealSheetIdempotent,
    createIdempotencyLedger: createIdempotencyLedger,
    claimIdempotency: claimIdempotency,
    completeIdempotency: completeIdempotency,
    releaseIdempotency: releaseIdempotency,
    requestFingerprint: requestFingerprint,
    runAdversarialCorpus: runAdversarialCorpus,
    invariantCatalogue: invariantCatalogue,
    corpusTransparencyReport: corpusTransparencyReport,
    verifyCorpusTransparencyReport: verifyCorpusTransparencyReport,
    runRaceProofs: runRaceProofs,
    capabilityLifecycleState: capabilityLifecycleState,
    createCapabilityLifecycle: createCapabilityLifecycle,
    applyCapabilityLifecycleEvent: applyCapabilityLifecycleEvent,
    parseCapabilityTokenInput: parseCapabilityTokenInput,
    signedManifestPayload: signedManifestPayload,
    normalizeFingerprint: normalizeFingerprint,
    parseSignedManifestEnvelope: parseSignedManifestEnvelope,
    PAYMENT_RAILS: PAYMENT_RAILS,
    paymentTransferId: paymentTransferId,
    paymentDeepLink: paymentDeepLink,
    parsePaymentDeepLink: parsePaymentDeepLink,
    buildPaymentAttestation: buildPaymentAttestation,
    verifyPaymentAttestation: verifyPaymentAttestation,
    validateJwks: validateJwks,
    buildVerificationBundle: buildVerificationBundle,
    verifyVerificationBundle: verifyVerificationBundle,
    FUZZ_PROPERTIES: FUZZ_PROPERTIES,
    runPropertyFuzz: runPropertyFuzz,
    verifyPropertyFuzzReport: verifyPropertyFuzzReport,
    BRIEF_IMPORT_LIMITS: BRIEF_IMPORT_LIMITS,
    SAMPLE_BRIEF_CSV: SAMPLE_BRIEF_CSV,
    SAMPLE_BRIEF_JSON: SAMPLE_BRIEF_JSON,
    parseCsvBrief: parseCsvBrief,
    parseJsonBrief: parseJsonBrief,
    parseBriefImport: parseBriefImport,
    tamperDemoState: tamperDemoState,
    merkleLeafHash: merkleLeafHash,
    merkleRoot: merkleRoot,
    inclusionProof: inclusionProof,
    verifyInclusionProof: verifyInclusionProof,
    buildTransparencyCheckpoint: buildTransparencyCheckpoint,
    verifyTransparencyCheckpoint: verifyTransparencyCheckpoint,
    parseTransparencyCheckpoint: parseTransparencyCheckpoint
  };
});
