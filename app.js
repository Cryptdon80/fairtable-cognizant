/*
 * FairTable prototype interface.
 *
 * Multi page flow: Brief, Offer, Checks, Arbiter, Deal sheet and Audit are
 * separate pages carrying one deal. Public terms, result, sheet and audit
 * live in sessionStorage for this tab only. Private mandates are sealed
 * by the server arbiter API when available. Only sealed tokens and salted
 * commitments are stored in the tab. Raw figures are cleared from fields,
 * never rendered to the other side, never logged, never in the audit.
 * Sample presets use disclosed demo figures so judges can run the flow.
 */
(function () {
  "use strict";
  var core = window.FairTableCore;

  function el(id) { return document.getElementById(id); }
  function on(id, event, fn) { var node = el(id); if (node) node.addEventListener(event, fn); }

  var STORE_KEY = "fairtable-deal-v1";
  var DEFAULT_FIELDS = {
    "brief-title": "Five product clips for a skincare launch", "brief-count": "5",
    "brief-deliverable": "short product clips", "brief-format": "Vertical 9:16",
    "brief-deadline": "3", "brief-revisions": "1", "brief-usage-days": "30",
    "brief-usage-type": "Paid social", "brief-captions": true,
    "brief-exclusivity": "14", "brief-feedback": "2", "brief-source-files": true,
    "brief-cancellation": true, "offer-name": "Sample creator",
    "offer-service": "Short product clips with captions", "offer-count": "5",
    "offer-format": "Vertical 9:16", "offer-delivery": "3", "offer-revisions": "1",
    "offer-usage-days": "30", "offer-usage-type": "Paid social",
    "offer-captions": true, "offer-exclusivity": "14", "offer-feedback": "2",
    "offer-source-files": true,
    "offer-cancellation": "Either side may cancel before work starts. Completed milestones stay payable."
  };
  var PUBLIC_FIELD_IDS = Object.keys(DEFAULT_FIELDS);
  var storedFields = {};

  function fieldValue(id) {
    var node = el(id);
    if (node) return node.type === "checkbox" ? node.checked : node.value;
    if (id in storedFields) return storedFields[id];
    return DEFAULT_FIELDS[id];
  }
  function text(id) { var v = fieldValue(id); return v == null ? "" : String(v).trim(); }
  function num(id) {
    var value = parseFloat(fieldValue(id));
    return isFinite(value) ? value : null;
  }
  function checked(id) { return fieldValue(id) === true; }
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function icon(name) {
    return '<svg aria-hidden="true"><use href="#icon-' + name + '"></use></svg>';
  }

  var state = {
    negotiation: core.createNegotiationState(),
    audit: [],
    result: null,
    sheet: null,
    sheetVersion: 0,
    lastSheetFingerprint: null,
    sideView: "creator",
    mandates: null,
    pendingMandates: { buyerMax: null, sellerMin: null },
    sealedTokens: null,
    serverArbiter: false,
    sheetHistory: [],
    mandateCommitments: null,
    checklist: null,
    lastBrief: null,
    lastOffer: null,
    attemptNote: ""
  };

  function saveStore() {
    PUBLIC_FIELD_IDS.forEach(function (id) {
      var node = el(id);
      if (node) storedFields[id] = node.type === "checkbox" ? node.checked : node.value;
    });
    delete storedFields["buyer-max"];
    delete storedFields["seller-min"];
    try {
      sessionStorage.setItem(STORE_KEY, JSON.stringify({
        fields: storedFields, negotiation: state.negotiation, audit: state.audit,
        result: state.result, checklist: state.checklist, lastBrief: state.lastBrief,
        lastOffer: state.lastOffer, sheet: state.sheet,
        sheetVersion: state.sheetVersion,
        lastSheetFingerprint: state.lastSheetFingerprint,
        sealedTokens: state.sealedTokens, serverArbiter: state.serverArbiter,
        sheetHistory: state.sheetHistory, mandateCommitments: state.mandateCommitments,
        attemptNote: state.attemptNote
      }));
    } catch (e) { /* session storage unavailable, page still works alone */ }
  }
  function loadStore() {
    try {
      var raw = sessionStorage.getItem(STORE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      storedFields = data.fields || {};
      ["negotiation","audit","result","checklist","lastBrief","lastOffer","sheet",
       "sheetVersion","lastSheetFingerprint","sealedTokens","serverArbiter","sheetHistory","mandateCommitments",
       "attemptNote"].forEach(function (key) {
        if (data[key] !== undefined && data[key] !== null) state[key] = data[key];
      });
    } catch (e) { storedFields = {}; }
  }

  var EVIDENCE = [
    {
      claim: "Portfolio of product clips",
      label: "linked",
      url: "https://example.com/portfolio",
      sourceType: "sample",
      ownership: "unverified",
      checkedAt: ""
    },
    { claim: "Fast turnaround on past brand work", label: "supplied", url: "" }
  ];
  var MILESTONES = [
    { label: "On approval", percent: 40 },
    { label: "On delivery", percent: 60 }
  ];

  function readBrief() {
    return {
      title: text("brief-title"),
      deliverableCount: num("brief-count"),
      deliverable: text("brief-deliverable"),
      format: text("brief-format"),
      captions: checked("brief-captions"),
      deadlineDays: num("brief-deadline"),
      revisions: num("brief-revisions"),
      usageDays: num("brief-usage-days"),
      usageType: text("brief-usage-type"),
      exclusivityDays: num("brief-exclusivity"),
      sourceFilesRequired: checked("brief-source-files"),
      feedbackDays: num("brief-feedback"),
      cancellationRequired: checked("brief-cancellation")
    };
  }

  function readOffer() {
    return {
      creatorName: text("offer-name"),
      service: text("offer-service"),
      deliverableCount: num("offer-count"),
      format: text("offer-format"),
      captions: checked("offer-captions"),
      deliveryDays: num("offer-delivery"),
      revisions: num("offer-revisions"),
      usageDays: num("offer-usage-days"),
      usageType: text("offer-usage-type"),
      exclusivityDays: num("offer-exclusivity"),
      sourceFilesIncluded: checked("offer-source-files"),
      feedbackDays: num("offer-feedback"),
      cancellationTerms: text("offer-cancellation"),
      milestones: MILESTONES,
      evidence: EVIDENCE
    };
  }

  function log(type, summary) {
    state.audit = core.appendAudit(state.audit, {
      at: new Date().toISOString(), type: type, summary: summary
    });
    renderAudit();
    saveStore();
  }

  function randomSalt() {
    var values = new Uint32Array(4);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(values);
    } else {
      for (var i = 0; i < values.length; i += 1) {
        values[i] = Math.floor(Math.random() * 4294967296);
      }
    }
    return Array.prototype.map.call(values, function (value) {
      return ("00000000" + value.toString(16)).slice(-8);
    }).join("");
  }

  /*
   * Lock mandates before negotiation. Typed figures are cleared from the
   * DOM, kept only in this closure, and represented publicly by salted
   * commitments. Replacing a lock requires typing both figures again.
   */
  async function sealOne(side, amount) {
    var response = await fetch("api/mandate", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ side: side, amount: amount })
    });
    if (!response.ok) throw new Error("seal failed");
    return response.json();
  }
  async function lockMandates() {
    var buyer = num("buyer-max");
    var seller = num("seller-min");
    if (buyer === null) buyer = state.pendingMandates.buyerMax;
    if (seller === null) seller = state.pendingMandates.sellerMin;
    if (buyer !== null || seller !== null) {
      if (!(buyer > 0) || !(seller > 0)) return null;
      try {
        var sealed = await Promise.all([sealOne("brand", buyer), sealOne("creator", seller)]);
        state.sealedTokens = { brand: sealed[0].token, creator: sealed[1].token };
        state.mandateCommitments = { brand: sealed[0].commitment, creator: sealed[1].commitment };
        state.serverArbiter = true;
        state.mandates = null;
        log("mandates", "Both private mandates sealed by the server arbiter. Browser holds sealed tokens only.");
      } catch (e) {
        /* Local fallback, honestly labelled. Raw figures stay in memory only. */
        state.serverArbiter = false;
        state.sealedTokens = null;
        state.mandates = { buyerMax: buyer, sellerMin: seller, currency: "NGN" };
        state.mandateCommitments = {
          brand: core.mandateCommitment("brand", buyer, randomSalt()),
          creator: core.mandateCommitment("creator", seller, randomSalt())
        };
        log("mandates", "Server arbiter unavailable. Local prototype fallback used, figures held in memory only.");
      }
      state.pendingMandates = { buyerMax: null, sellerMin: null };
      if (el("buyer-max")) el("buyer-max").value = "";
      if (el("seller-min")) el("seller-min").value = "";
      if (el("buyer-mandate-status")) el("buyer-mandate-status").textContent =
        "Brand mandate sealed. Commitment " + state.mandateCommitments.brand + ".";
      if (el("seller-mandate-status")) el("seller-mandate-status").textContent =
        "Creator mandate sealed. Commitment " + state.mandateCommitments.creator + ".";
    }
    saveStore();
    return state.sealedTokens || state.mandates;
  }

  function renderAudit() {
    if (typeof renderTimeline === "function") renderTimeline();
    var list = el("audit-list");
    if (!list) return;
    if (state.audit.length === 0) {
      list.innerHTML = '<li class="audit-empty">No steps yet. Load a sample or fill the brief, then run the checks.</li>';
      return;
    }
    list.innerHTML = state.audit.map(function (entry) {
      return "<li><span class=\"seq\">" + entry.seq + "</span><div><strong>" +
        esc(entry.summary) + "</strong><small>" + esc(entry.type) +
        " · hash " + esc(entry.hash) + "</small></div></li>";
    }).join("") + '<li class="audit-verify"><span class="seq">' + icon("shield") +
      "</span><div><strong>Hash chain " +
      (core.verifyAudit(state.audit) ? "verified" : "broken") +
      "</strong><small>Editing an old entry breaks this check</small></div></li>";
  }

  function viewRows(pairs) {
    return pairs.map(function (pair) {
      return "<div><dt>" + esc(pair[0]) + "</dt><dd>" + esc(pair[1]) + "</dd></div>";
    }).join("");
  }

  function renderSideView() {
    if (!el("side-view")) return;
    var brief = readBrief();
    var offer = readOffer();
    var result = state.result;
    var offerText = result && result.outcome === "deal"
      ? core.formatMoney(result.offer, result.currency)
      : "Not decided yet";

    if (state.sideView === "creator") {
      var view = core.toCreatorView(brief, result);
      el("side-view").innerHTML = viewRows([
        ["Brief", view.brief.title || "Not set"],
        ["Deliverables", view.brief.deliverableCount + " x " + view.brief.deliverable],
        ["Format", view.brief.format],
        ["Captions", view.brief.captions ? "Required" : "Not required"],
        ["Deadline", view.brief.deadlineDays + " days"],
        ["Revisions", view.brief.revisions + " round"],
        ["Usage rights", view.brief.usageDays + " days, " + view.brief.usageType],
        ["Exclusivity", view.brief.exclusivityDays + " days"],
        ["Source files", view.brief.sourceFilesRequired ? "Required" : "Not required"],
        ["Feedback window", view.brief.feedbackDays + " days"],
        ["Fair offer", offerText]
      ]);
      el("side-view-note").innerHTML = icon("lock") +
        "<span>The brand private maximum is not in this view. The creator sees the brief and the fair offer figure only.</span>";
    } else {
      var brand = core.toBrandView(offer, result);
      el("side-view").innerHTML = viewRows([
        ["Creator", brand.creator.name || "Not set"],
        ["Service", brand.creator.service],
        ["Clips covered", String(brand.creator.deliverableCount)],
        ["Format", brand.creator.format],
        ["Delivery", brand.creator.deliveryDays + " days"],
        ["Revisions", brand.creator.revisions + " round"],
        ["Usage rights", brand.creator.usageDays + " days, " + (brand.creator.usageType || "Not stated")],
        ["Exclusivity", brand.creator.exclusivityDays + " days"],
        ["Source files", brand.creator.sourceFilesIncluded ? "Included" : "Not included"],
        ["Evidence", brand.creator.evidence.map(function (entry) {
          return entry.claim + " (" + entry.label + ")";
        }).join(". ")],
        ["Fair offer", offerText]
      ]);
      el("side-view-note").innerHTML = icon("lock") +
        "<span>The creator private minimum is not in this view. The brand sees the public offer terms and the fair offer figure only.</span>";
    }
  }

  function setSideView(which) {
    if (!el("tab-creator")) return;
    state.sideView = which;
    el("tab-creator").classList.toggle("is-active", which === "creator");
    el("tab-brand").classList.toggle("is-active", which === "brand");
    el("tab-creator").setAttribute("aria-selected", which === "creator" ? "true" : "false");
    el("tab-brand").setAttribute("aria-selected", which === "brand" ? "true" : "false");
    renderSideView();
  }

  function statusMeta(status) {
    if (status === "ok") return { cls: "status-ok", icon: "check", pill: "pill-ok", label: "Checked" };
    if (status === "unproven") return { cls: "status-warn", icon: "alert", pill: "pill-warn", label: "Unproven" };
    return { cls: "status-bad", icon: "cross", pill: "pill-bad", label: status === "missing" ? "Missing" : "Mismatch" };
  }

  function renderChecklist(check) {
    if (!el("checklist-wrap") || !check) return;
    el("checklist-wrap").hidden = false;
    el("checklist").innerHTML = check.items.map(function (item) {
      var meta = statusMeta(item.status);
      return "<li><span class=\"status-icon " + meta.cls + "\">" + icon(meta.icon) + "</span>" +
        "<div><strong>" + esc(item.label) + " <span class=\"pill " + meta.pill + "\">" + meta.label + "</span></strong>" +
        "<small>" + esc(item.detail) + "</small></div></li>";
    }).join("");
  }

  function renderPaths(brief, offer, check, result) {
    var panel = el("path-panel");
    if (!panel || !brief || !offer || !check || !result) return;
    var paths = core.suggestPaths(brief, offer, check, result);
    if (!paths.length) {
      panel.hidden = true;
      panel.innerHTML = "";
      return;
    }
    panel.hidden = false;
    panel.innerHTML = '<p class="kicker">Path to a deal</p><h3>Change scope or rights, not private limits</h3>' +
      '<div class="path-grid">' + paths.map(function (path) {
        return '<article><strong>' + esc(path.title) + '</strong><p>' + esc(path.detail) +
          '</p><small>' + esc(path.tradeoff) + '</small></article>';
      }).join("") + "</div>";
  }

  function renderResult(result, attemptsUsed, totalAttemptsUsed) {
    var box = el("arbiter-result");
    if (!box || !result) return;
    if (el("arbiter-empty")) el("arbiter-empty").hidden = true;
    box.hidden = false;
    box.className = "arbiter arbiter-" + result.outcome;

    if (result.outcome === "deal") {
      box.innerHTML =
        '<p class="kicker">Arbiter result. Fair offer</p>' +
        '<p class="price">' + esc(core.formatMoney(result.offer, result.currency)) + "</p>" +
        "<p>" + esc(result.reason) + " " + esc(result.priceRule || "") +
        " Neither exact limit is shown. Both people must approve the same deal sheet below.</p>";
    } else if (result.outcome === "no-deal") {
      box.innerHTML =
        '<p class="kicker">Arbiter result. No deal</p>' +
        '<p class="price">No deal on these terms</p>' +
        "<p>" + esc(result.reason) + " Neither private limit is shown. Change a term, such as scope, deadline or usage, and run again. The agents will not talk either side into a bad deal.</p>";
    } else if (result.outcome === "blocked") {
      box.innerHTML =
        '<p class="kicker">Blocked before price</p>' +
        '<p class="price">Terms need fixing first</p>' +
        "<p>" + esc(result.reason) + "</p><p>" +
        result.blockers.map(esc).join("<br>") + "</p>";
    } else if (result.outcome === "attempt-limit") {
      box.innerHTML =
        '<p class="kicker">Attempt limit</p>' +
        '<p class="price">These exact terms are closed</p>' +
        "<p>" + esc(result.reason) + " This stops repeated runs being used to probe for the other side private limit.</p>";
    } else {
      box.innerHTML =
        '<p class="kicker">Arbiter result</p>' +
        '<p class="price">Mandates not set</p>' +
        "<p>" + esc(result.reason) + " Load a sample or enter both private figures, then run again.</p>";
    }

    if ((attemptsUsed || totalAttemptsUsed) && el("attempt-note")) {
      state.attemptNote =
        "Runs on these exact terms: " + (attemptsUsed || 0) + " of " + core.MAX_ATTEMPTS_PER_TERMS +
        ". Total for this pair: " + (totalAttemptsUsed || 0) + " of " + core.MAX_TOTAL_ATTEMPTS +
        ". Changing terms does not reset the pair budget.";
      el("attempt-note").textContent =
        "Runs on these exact terms: " + (attemptsUsed || 0) + " of " + core.MAX_ATTEMPTS_PER_TERMS +
        ". Total for this pair: " + (totalAttemptsUsed || 0) + " of " + core.MAX_TOTAL_ATTEMPTS +
        ". Changing terms does not reset the pair budget.";
    }
  }

  function renderSheet(sheet) {
    var card = el("deal-sheet-card");
    if (!card) return;
    if (el("sheet-empty")) el("sheet-empty").hidden = !!sheet;
    if (!sheet) {
      card.hidden = true;
      if (el("deal-sheet")) el("deal-sheet").innerHTML = "";
      return;
    }
    card.hidden = false;

    var rows = [
      ["Brand brief", sheet.brandBrief],
      ["Creator", sheet.creatorName],
      ["Deliverables", sheet.deliverables],
      ["Format", sheet.format + (sheet.captions ? ", captions on every clip" : "")],
      ["Deadline", "Delivery in " + sheet.deliveryDays + " days, inside the " + sheet.deadlineDays + " day deadline"],
      ["Revisions", sheet.revisions + " revision round included"],
      ["Usage rights", sheet.usageDays + " days of " + sheet.usageType.toLowerCase() + " usage"],
      ["Exclusivity", sheet.exclusivityDays === null ? "Not stated" : sheet.exclusivityDays + " days category exclusivity"],
      ["Source files", sheet.sourceFilesIncluded ? "Editable source files included" : "Not included"],
      ["Feedback window", sheet.feedbackDays === null ? "Not stated" : sheet.feedbackDays + " days for one consolidated list"],
      ["Cancellation", sheet.cancellationTerms || "Not stated"],
      ["Milestones", sheet.milestones.map(function (m) {
        return m.label + ": " + m.percent + " percent, " + core.formatMoney(m.amount, sheet.currency);
      }).join(". ")],
      ["Evidence", sheet.evidence.map(function (entry) {
        return entry.claim + " (" + entry.label + ")";
      }).join(". ")]
    ];

    var approvals = sheet.approvals || {
      brand: { status: "pending" }, creator: { status: "pending" }
    };
    el("approval-grid").innerHTML = ["brand", "creator"].map(function (side) {
      var status = approvals[side] ? approvals[side].status : "pending";
      return '<div class="approval-card approval-' + esc(status) + '"><small>' +
        esc(side) + '</small><strong>' + esc(status.replace("-", " ")) +
        '</strong><span>Fingerprint ' + esc(sheet.fingerprint) + "</span></div>";
    }).join("");
    var decisionHtml = "";
    if (sheet.status === "approved") {
      decisionHtml = '<div class="decision decision-approved">' + icon("check") +
        "<span>Approved by both brand and creator for deal sheet version " + sheet.version +
        ", fingerprint " + esc(sheet.fingerprint) +
        ". This records agreement to these exact terms. No money has moved.</span></div>";
    } else if (sheet.status === "rejected") {
      decisionHtml = '<div class="decision decision-rejected">' + icon("cross") +
        "<span>Rejected by the " + esc(sheet.decidedBy || "brand") + ". Deal sheet version " + sheet.version +
        " is closed. Change a term and run again to issue a new version.</span></div>";
    } else if (approvals.brand.status === "approved" || approvals.creator.status === "approved") {
      var waitingFor = approvals.brand.status === "approved" ? "creator" : "brand";
      decisionHtml = '<div class="decision decision-pending">' + icon("clock") +
        "<span>One approval recorded. Waiting for the " + waitingFor +
        " to approve the same fingerprint. This is not a deal yet.</span></div>";
    }

    el("deal-sheet").innerHTML =
      '<div class="sheet"><div class="sheet-top">' +
      '<div><div class="sheet-price">' + esc(core.formatMoney(sheet.price, sheet.currency)) + "</div>" +
      "<div>Fair offer for the full brief</div></div>" +
      '<div class="sheet-meta">Version ' + sheet.version + "<br>Fingerprint " + esc(sheet.fingerprint) +
      "<br>Status: " + esc(sheet.status.replace("-", " ")) + "</div></div>" +
      "<table><tbody>" + rows.map(function (row) {
        return "<tr><th>" + esc(row[0]) + "</th><td>" + esc(row[1]) + "</td></tr>";
      }).join("") + "</tbody></table></div>" + decisionHtml;

    var decided = sheet.status !== "pending-approval";
    el("approve-brand").disabled = decided || approvals.brand.status !== "pending";
    el("reject-brand").disabled = decided || approvals.brand.status !== "pending";
    el("approve-creator").disabled = decided || approvals.creator.status !== "pending";
    el("reject-creator").disabled = decided || approvals.creator.status !== "pending";
  }

  async function runNegotiation() {
    var brief = readBrief();
    var offer = readOffer();
    var briefCheck = core.validateBrief(brief);
    if (!briefCheck.ok) {
      var invalid = {
        outcome: "invalid", offer: null, currency: "NGN",
        reason: "The brief is incomplete. " + briefCheck.errors.join(" ")
      };
      state.result = invalid;
      renderResult(invalid);
      log("brief", "Brief check failed. Negotiation did not run.");
      renderSideView();
      return;
    }

    log("brief", "Brief read: " + brief.deliverableCount + " clips, " +
      brief.deadlineDays + " day deadline, " + brief.usageDays + " days of usage.");

    var locked = await lockMandates();
    var run;
    if (state.serverArbiter && state.sealedTokens) {
      try {
        var response = await fetch("api/negotiate", {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ brandToken: state.sealedTokens.brand,
            creatorToken: state.sealedTokens.creator, brief: brief, offer: offer,
            negotiation: state.negotiation })
        });
        var data = await response.json();
        if (!response.ok || !data.ok) throw new Error(data.error || "server arbiter failed");
        run = data;
        log("arbiter", "Server Mandate-Constrained Fair Offer Engine ran. Raw mandates never returned to the browser.");
      } catch (e) {
        state.result = { outcome: "invalid", offer: null, currency: "NGN",
          reason: "Sealed mandates could not be opened by the server. Re-lock both figures and run again." };
        renderResult(state.result); saveStore(); return;
      }
    } else {
      run = core.runNegotiation(state.negotiation, brief, offer, locked || {
        buyerMax: null, sellerMin: null, currency: "NGN"
      });
    }
    state.negotiation = run.state;
    state.result = run.result;
    state.checklist = run.checklist;
    state.lastBrief = brief;
    state.lastOffer = offer;

    renderChecklist(run.checklist);
    if (run.checklist.blocked) {
      log("terms check", "Terms check blocked the deal. " +
        run.checklist.blockers.length + " required term problem found.");
    } else {
      log("terms check", "Evidence and terms checklist passed. Unproven claims stay labelled.");
    }

    renderResult(run.result, run.attemptsUsed, run.totalAttemptsUsed);
    renderPaths(brief, offer, run.checklist, run.result);

    if (run.result.outcome === "deal") {
      log("arbiter", "Deterministic arbiter returned a fair offer of " +
        core.formatMoney(run.result.offer, run.result.currency) + ".");
      var built = core.buildDealSheet(brief, offer, run.result, state.sheetVersion + 1);
      if (built.ok) {
        if (state.sheet && built.sheet.fingerprint === state.lastSheetFingerprint) {
          log("deal sheet", "Same terms rerun. Existing deal sheet version " +
            state.sheet.version + " and its approvals stay in place.");
        } else {
          state.sheetVersion += 1;
          built.sheet.version = state.sheetVersion;
          state.lastSheetFingerprint = built.sheet.fingerprint;
          state.sheet = built.sheet;
          state.sheetHistory = state.sheetHistory.concat([{version:built.sheet.version,fingerprint:built.sheet.fingerprint,price:built.sheet.price,status:built.sheet.status,at:new Date().toISOString()}]);
          log("deal sheet", "Deal sheet version " + state.sheet.version +
            " issued, fingerprint " + state.sheet.fingerprint + ". Waiting for both people.");
        }
      } else {
        state.sheet = null;
      }
    } else {
      state.sheet = null;
      if (run.result.outcome === "no-deal") {
        log("arbiter", "Deterministic arbiter returned no deal. Private limits stay private.");
      } else if (run.result.outcome === "attempt-limit") {
        log("arbiter", "Attempt limit reached for these exact terms.");
      } else if (run.result.outcome === "invalid") {
        log("arbiter", "Arbiter did not run. A private mandate is missing.");
      }
    }

    renderSheet(state.sheet);
    renderSideView();
    if (el("checks-next")) el("checks-next").hidden = false;
    saveStore();
  }

  function decide(decision, actor) {
    if (!state.sheet) return;
    var outcome = core.decideDealSheet(state.sheet, decision, actor);
    if (!outcome.ok) return;
    state.sheet = outcome.sheet;
    log("human decision", actor + " " + decision + " deal sheet version " +
      state.sheet.version + ", fingerprint " + state.sheet.fingerprint +
      ". Sheet status: " + state.sheet.status + ".");
    renderSheet(state.sheet);
    saveStore();
  }

  function setField(id, value) {
    if (id !== "buyer-max" && id !== "seller-min") storedFields[id] = value;
    if (el(id)) el(id).value = value;
  }
  function setCheck(id, value) {
    storedFields[id] = value;
    if (el(id)) el(id).checked = value;
  }

  function loadSample(kind) {
    /* A sample is a fresh demo run, so judges always get the full flow. */
    state.negotiation = core.createNegotiationState();
    state.audit = [];
    state.result = null;
    state.sheet = null;
    state.sheetVersion = 0;
    state.lastSheetFingerprint = null;
    state.mandates = null;
    state.pendingMandates = { buyerMax: null, sellerMin: null };
    state.sealedTokens = null;
    state.sheetHistory = [];
    state.mandateCommitments = null;
    state.checklist = null;
    /* Disclosed demo figures. Real mandates are typed by each side. */
    setField("brief-title", "Five product clips for a skincare launch");
    setField("brief-count", 5);
    setField("brief-deliverable", "short product clips");
    setField("brief-format", "Vertical 9:16");
    setField("brief-deadline", 3);
    setField("brief-revisions", 1);
    setField("brief-usage-days", 30);
    setField("brief-usage-type", "Paid social");
    setCheck("brief-captions", true);
    setField("brief-exclusivity", 14);
    setField("brief-feedback", 2);
    setCheck("brief-source-files", true);
    setCheck("brief-cancellation", true);

    setField("offer-name", "Sample creator");
    setField("offer-service", "Short product clips with captions");
    setField("offer-count", 5);
    setField("offer-format", "Vertical 9:16");
    setField("offer-delivery", 3);
    setField("offer-revisions", 1);
    setField("offer-usage-days", 30);
    setField("offer-usage-type", "Paid social");
    setCheck("offer-captions", true);
    setField("offer-exclusivity", 14);
    setField("offer-feedback", 2);
    setCheck("offer-source-files", true);
    setField("offer-cancellation", "Either side may cancel before work starts. Completed milestones stay payable.");

    if (kind === "deal") {
      setField("buyer-max", 180000);
      setField("seller-min", 120000);
      state.pendingMandates = { buyerMax: 180000, sellerMin: 120000 };
      log("sample", "Sample deal loaded. Demo mandates are disclosed sample figures.");
    } else if (kind === "no-deal") {
      setField("buyer-max", 90000);
      setField("seller-min", 120000);
      state.pendingMandates = { buyerMax: 90000, sellerMin: 120000 };
      log("sample", "No deal sample loaded. Demo mandates are disclosed sample figures.");
    } else if (kind === "missing") {
      setField("buyer-max", 180000);
      setField("seller-min", 120000);
      state.pendingMandates = { buyerMax: 180000, sellerMin: 120000 };
      setField("offer-usage-days", "");
      setField("offer-usage-type", "");
      setField("offer-revisions", "");
      setField("offer-exclusivity", "");
      setField("offer-feedback", "");
      setCheck("offer-source-files", false);
      setField("offer-cancellation", "");
      log("sample", "Missing terms sample loaded. Usage rights and revisions are unstated.");
    }
    renderSideView();
    runNegotiation();
    if (el("run-heading")) el("run-heading").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetRun() {
    state.negotiation = core.createNegotiationState();
    state.audit = [];
    state.result = null;
    state.sheet = null;
    state.sheetVersion = 0;
    state.lastSheetFingerprint = null;
    state.mandates = null;
    state.pendingMandates = { buyerMax: null, sellerMin: null };
    state.sealedTokens = null;
    state.sheetHistory = [];
    state.mandateCommitments = null;
    state.checklist = null;
    state.lastBrief = null;
    state.lastOffer = null;
    state.attemptNote = "";
    storedFields = {};
    try { sessionStorage.removeItem(STORE_KEY); } catch (e) {}
    if (el("buyer-max")) el("buyer-max").value = "";
    if (el("seller-min")) el("seller-min").value = "";
    if (el("checklist-wrap")) el("checklist-wrap").hidden = true;
    if (el("arbiter-result")) el("arbiter-result").hidden = true;
    if (el("arbiter-empty")) el("arbiter-empty").hidden = false;
    if (el("path-panel")) el("path-panel").hidden = true;
    if (el("checks-next")) el("checks-next").hidden = true;
    if (el("attempt-note")) el("attempt-note").textContent =
      "At most 3 runs on identical terms and 6 total for this pair. Changing terms does not reset the budget.";
    renderSheet(null);
    renderAudit();
    renderSideView();
  }


  function renderTimeline() {
    var box = el("negotiation-timeline");
    if (!box) return;
    var agents = [
      ["Brand agent", state.lastBrief ? "Brief published" : "Waiting for brief"],
      ["Creator agent", state.lastOffer ? "Public offer received" : "Waiting for offer"],
      ["Fair Offer Engine", state.result ? state.result.outcome.replace("-", " ") : "Not run yet"],
      ["Humans", state.sheet ? state.sheet.status.replace("-", " ") : "No sheet yet"]
    ];
    box.innerHTML = '<div class="agent-status-grid">' + agents.map(function (a) {
      return '<article><small>' + esc(a[0]) + '</small><strong>' + esc(a[1]) + '</strong></article>';
    }).join("") + '</div>' + (state.audit.length
      ? '<ol class="timeline-list">' + state.audit.map(function (e) {
          return '<li><span>' + e.seq + '</span><div><strong>' + esc(e.summary) + '</strong><small>' +
            esc(e.type) + ' · ' + esc(e.at || "") + ' · hash ' + esc(e.hash) + '</small></div></li>';
        }).join("") + '</ol>'
      : '<p>No negotiation events yet. Run the sample deal.</p>');
  }
  function downloadJson(name, data) {
    var blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    var a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 500);
  }
  function renderAuditActions() {
    var out = el("audit-action-output");
    if (!out) return;
    on("verify-audit", "click", function () {
      var detailed = core.verifyAuditDetailed(state.audit);
      out.innerHTML = '<strong>Chain ' + (detailed.ok ? "verified" : "broken") + '.</strong>' +
        detailed.rows.map(function (r) {
          return '<p>' + r.seq + '. ' + esc(r.type) + ': ' + (r.ok ? "verified" : "failed") + '. ' + esc(r.detail) + '</p>';
        }).join("");
    });
    on("tamper-test", "click", function () {
      if (!state.audit.length) { out.textContent = "Run a sample first, then tamper with a copy."; return; }
      var copy = JSON.parse(JSON.stringify(state.audit));
      copy[0].summary = "Tampered summary";
      out.innerHTML = '<strong>Tamper test on a copy: ' +
        (core.verifyAudit(copy) ? "not detected" : "detected, chain broken") +
        '.</strong><p>Your real audit was not changed and still ' +
        (core.verifyAudit(state.audit) ? "verifies." : "does not verify.") + '</p>';
    });
    on("export-receipt", "click", function () {
      downloadJson("fairtable-receipt.json",
        core.buildReceipt(state.sheet, state.audit, state.mandateCommitments, new Date().toISOString()));
      out.textContent = "Receipt exported. It contains the sheet, audit chain and commitments. No private mandate.";
    });
  }
  function renderSheetHistory() {
    var box = el("sheet-history");
    if (!box) return;
    box.innerHTML = state.sheetHistory.length
      ? state.sheetHistory.map(function (h) {
          return '<p>Version ' + h.version + ' · ' + esc(core.formatMoney(h.price, "NGN")) +
            ' · fingerprint ' + esc(h.fingerprint) + ' · ' + esc(h.at) + '</p>';
        }).join("")
      : '<p>No deal sheet versions yet.</p>';
    on("export-sheet", "click", function () {
      if (state.sheet) downloadJson("fairtable-deal-sheet.json",
        core.buildReceipt(state.sheet, state.audit, state.mandateCommitments, new Date().toISOString()));
    });
  }
  function renderSimulator() {
    var out = el("simulator-output");
    if (!out) return;
    function update() {
      var base = state.lastBrief || readBrief();
      var sim = core.valuationSimulator(base, {
        deliverableCount: num("sim-count"), usageDays: num("sim-usage"),
        revisions: num("sim-revisions"), exclusivityDays: num("sim-exclusivity")
      });
      if (!sim) return;
      var basePrice = state.result && state.result.offer ? state.result.offer : null;
      out.innerHTML = '<strong>' + (sim.percentChange >= 0 ? "+" : "") + sim.percentChange +
        '% indicative scope value</strong>' + (basePrice
          ? '<p>Against the current fair offer, that scope reads about ' +
            esc(core.formatMoney(Math.round(basePrice * sim.factor / 1000) * 1000, "NGN")) + '.</p>' : '') +
        '<p>' + esc(sim.basis) + '</p>';
      ["sim-count","sim-usage","sim-revisions","sim-exclusivity"].forEach(function (id) {
        if (el(id + "-value")) el(id + "-value").textContent = el(id).value;
      });
    }
    ["sim-count","sim-usage","sim-revisions","sim-exclusivity"].forEach(function (id) {
      on(id, "input", update);
    });
    update();
  }

  on("preset-deal", "click", function () { loadSample("deal"); });
  on("preset-no-deal", "click", function () { loadSample("no-deal"); });
  on("preset-missing", "click", function () { loadSample("missing"); });
  on("run-negotiation", "click", runNegotiation);
  on("reset-run", "click", resetRun);
  on("approve-brand", "click", function () { decide("approved", "brand"); });
  on("approve-creator", "click", function () { decide("approved", "creator"); });
  on("reject-brand", "click", function () { decide("rejected", "brand"); });
  on("reject-creator", "click", function () { decide("rejected", "creator"); });
  on("tab-creator", "click", function () { setSideView("creator"); });
  on("tab-brand", "click", function () { setSideView("brand"); });

  loadStore();
  PUBLIC_FIELD_IDS.forEach(function (id) {
    var node = el(id);
    if (node && id in storedFields) {
      if (node.type === "checkbox") node.checked = storedFields[id] === true;
      else node.value = storedFields[id];
    }
    if (node) {
      node.addEventListener("input", function () { saveStore(); renderSideView(); });
      node.addEventListener("change", function () { saveStore(); renderSideView(); });
    }
  });
  /* Typed mandates enter the tab session only, masked fields stay masked. */
  [["buyer-max", "buyerMax"], ["seller-min", "sellerMin"]].forEach(function (pair) {
    var node = el(pair[0]);
    if (!node) return;
    node.addEventListener("input", function () {
      var value = parseFloat(node.value);
      state.pendingMandates[pair[1]] = isFinite(value) && value > 0 ? value : null;
      state.mandateCommitments = null;
      state.sealedTokens = null;
    });
  });
  if (state.sealedTokens && state.mandateCommitments && el("buyer-mandate-status")) {
    el("buyer-mandate-status").textContent = "Brand mandate sealed server side. Commitment " + state.mandateCommitments.brand + ".";
  }
  if (state.sealedTokens && state.mandateCommitments && el("seller-mandate-status")) {
    el("seller-mandate-status").textContent = "Creator mandate sealed server side. Commitment " + state.mandateCommitments.creator + ".";
  }

  renderAudit();
  renderSideView();
  if (state.checklist) renderChecklist(state.checklist);
  if (state.result) {
    renderResult(state.result);
    renderPaths(state.lastBrief, state.lastOffer, state.checklist, state.result);
    if (el("checks-next")) el("checks-next").hidden = false;
  }
  if (state.attemptNote && el("attempt-note")) el("attempt-note").textContent = state.attemptNote;
  renderSheet(state.sheet);
  renderTimeline();
  renderAuditActions();
  renderSheetHistory();
  renderSimulator();

  /* Sample links from Home and the menu land here and run once. */
  try {
    var sample = new URLSearchParams(window.location.search).get("sample");
    if (sample && el("run-negotiation")) {
      window.history.replaceState(null, "", window.location.pathname);
      loadSample(sample === "no-deal" || sample === "missing" ? sample : "deal");
    }
  } catch (e) { /* no sample requested */ }
})();
