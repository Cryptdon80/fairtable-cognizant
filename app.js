/*
 * FairTable prototype interface.
 *
 * Private mandates are read from the masked fields at run time, passed to
 * the deterministic arbiter in core.js, and never rendered anywhere else.
 * They are not stored, not logged, and not written to the audit trail.
 * Sample presets use disclosed demo figures so judges can run the flow.
 */
(function () {
  "use strict";
  var core = window.FairTableCore;

  function el(id) { return document.getElementById(id); }
  function text(id) { return el(id).value.trim(); }
  function num(id) {
    var value = parseFloat(el(id).value);
    return isFinite(value) ? value : null;
  }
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
    mandateCommitments: null
  };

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
      captions: el("brief-captions").checked,
      deadlineDays: num("brief-deadline"),
      revisions: num("brief-revisions"),
      usageDays: num("brief-usage-days"),
      usageType: text("brief-usage-type"),
      exclusivityDays: num("brief-exclusivity"),
      sourceFilesRequired: el("brief-source-files").checked,
      feedbackDays: num("brief-feedback"),
      cancellationRequired: el("brief-cancellation").checked
    };
  }

  function readOffer() {
    return {
      creatorName: text("offer-name"),
      service: text("offer-service"),
      deliverableCount: num("offer-count"),
      format: text("offer-format"),
      captions: el("offer-captions").checked,
      deliveryDays: num("offer-delivery"),
      revisions: num("offer-revisions"),
      usageDays: num("offer-usage-days"),
      usageType: text("offer-usage-type"),
      exclusivityDays: num("offer-exclusivity"),
      sourceFilesIncluded: el("offer-source-files").checked,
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
  function lockMandates() {
    var buyer = num("buyer-max");
    var seller = num("seller-min");
    if (buyer !== null || seller !== null) {
      if (!(buyer > 0) || !(seller > 0)) return null;
      state.mandates = { buyerMax: buyer, sellerMin: seller, currency: "NGN" };
      state.mandateCommitments = {
        brand: core.mandateCommitment("brand", buyer, randomSalt()),
        creator: core.mandateCommitment("creator", seller, randomSalt())
      };
      el("buyer-max").value = "";
      el("seller-min").value = "";
      el("buyer-mandate-status").textContent =
        "Brand mandate locked. Commitment " + state.mandateCommitments.brand +
        ". The figure has been cleared from this field.";
      el("seller-mandate-status").textContent =
        "Creator mandate locked. Commitment " + state.mandateCommitments.creator +
        ". The figure has been cleared from this field.";
      log("mandates", "Both private mandates locked. Public commitments issued, figures cleared from the page fields.");
    }
    return state.mandates;
  }

  function renderAudit() {
    var list = el("audit-list");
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

    if (attemptsUsed || totalAttemptsUsed) {
      el("attempt-note").textContent =
        "Runs on these exact terms: " + (attemptsUsed || 0) + " of " + core.MAX_ATTEMPTS_PER_TERMS +
        ". Total for this pair: " + (totalAttemptsUsed || 0) + " of " + core.MAX_TOTAL_ATTEMPTS +
        ". Changing terms does not reset the pair budget.";
    }
  }

  function renderSheet(sheet) {
    var card = el("deal-sheet-card");
    if (!sheet) {
      card.hidden = true;
      el("deal-sheet").innerHTML = "";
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

  function runNegotiation() {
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

    var mandates = lockMandates();
    var run = core.runNegotiation(state.negotiation, brief, offer, mandates || {
      buyerMax: null, sellerMin: null, currency: "NGN"
    });
    state.negotiation = run.state;
    state.result = run.result;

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
  }

  function setField(id, value) { el(id).value = value; }

  function loadSample(kind) {
    /* Disclosed demo figures. Real mandates are typed by each side. */
    setField("brief-title", "Five product clips for a skincare launch");
    setField("brief-count", 5);
    setField("brief-deliverable", "short product clips");
    setField("brief-format", "Vertical 9:16");
    setField("brief-deadline", 3);
    setField("brief-revisions", 1);
    setField("brief-usage-days", 30);
    setField("brief-usage-type", "Paid social");
    el("brief-captions").checked = true;
    setField("brief-exclusivity", 14);
    setField("brief-feedback", 2);
    el("brief-source-files").checked = true;
    el("brief-cancellation").checked = true;

    setField("offer-name", "Sample creator");
    setField("offer-service", "Short product clips with captions");
    setField("offer-count", 5);
    setField("offer-format", "Vertical 9:16");
    setField("offer-delivery", 3);
    setField("offer-revisions", 1);
    setField("offer-usage-days", 30);
    setField("offer-usage-type", "Paid social");
    el("offer-captions").checked = true;
    setField("offer-exclusivity", 14);
    setField("offer-feedback", 2);
    el("offer-source-files").checked = true;
    setField("offer-cancellation", "Either side may cancel before work starts. Completed milestones stay payable.");

    if (kind === "deal") {
      setField("buyer-max", 180000);
      setField("seller-min", 120000);
      log("sample", "Sample deal loaded. Demo mandates are disclosed sample figures.");
    } else if (kind === "no-deal") {
      setField("buyer-max", 90000);
      setField("seller-min", 120000);
      log("sample", "No deal sample loaded. Demo mandates are disclosed sample figures.");
    } else if (kind === "missing") {
      setField("buyer-max", 180000);
      setField("seller-min", 120000);
      setField("offer-usage-days", "");
      setField("offer-usage-type", "");
      setField("offer-revisions", "");
      setField("offer-exclusivity", "");
      setField("offer-feedback", "");
      el("offer-source-files").checked = false;
      setField("offer-cancellation", "");
      log("sample", "Missing terms sample loaded. Usage rights and revisions are unstated.");
    }
    renderSideView();
    runNegotiation();
    el("run-heading").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function resetRun() {
    state.negotiation = core.createNegotiationState();
    state.audit = [];
    state.result = null;
    state.sheet = null;
    state.sheetVersion = 0;
    state.lastSheetFingerprint = null;
    state.mandates = null;
    state.mandateCommitments = null;
    el("buyer-max").value = "";
    el("seller-min").value = "";
    el("buyer-mandate-status").textContent =
      "On run, the figure is locked in memory, cleared from this field, and replaced by a salted commitment.";
    el("seller-mandate-status").textContent =
      "On run, the figure is locked in memory, cleared from this field, and replaced by a salted commitment.";
    el("checklist-wrap").hidden = true;
    el("arbiter-result").hidden = true;
    el("path-panel").hidden = true;
    el("attempt-note").textContent =
      "At most 3 runs on identical terms and 6 total for this pair. Changing terms does not reset the budget.";
    renderSheet(null);
    renderAudit();
    renderSideView();
  }

  el("preset-deal").addEventListener("click", function () { loadSample("deal"); });
  el("preset-no-deal").addEventListener("click", function () { loadSample("no-deal"); });
  el("preset-missing").addEventListener("click", function () { loadSample("missing"); });
  el("run-negotiation").addEventListener("click", runNegotiation);
  el("reset-run").addEventListener("click", resetRun);
  el("approve-brand").addEventListener("click", function () { decide("approved", "brand"); });
  el("approve-creator").addEventListener("click", function () { decide("approved", "creator"); });
  el("reject-brand").addEventListener("click", function () { decide("rejected", "brand"); });
  el("reject-creator").addEventListener("click", function () { decide("rejected", "creator"); });
  el("tab-creator").addEventListener("click", function () { setSideView("creator"); });
  el("tab-brand").addEventListener("click", function () { setSideView("brand"); });

  ["brief-title", "brief-count", "brief-deliverable", "brief-format", "brief-deadline",
   "brief-revisions", "brief-usage-days", "brief-usage-type", "brief-captions",
   "brief-exclusivity", "brief-feedback", "brief-source-files", "brief-cancellation",
   "offer-name", "offer-service", "offer-count", "offer-format", "offer-delivery",
   "offer-revisions", "offer-usage-days", "offer-usage-type", "offer-captions",
   "offer-exclusivity", "offer-feedback", "offer-source-files", "offer-cancellation"
  ].forEach(function (id) {
    el(id).addEventListener("input", renderSideView);
    el(id).addEventListener("change", renderSideView);
  });

  renderAudit();
  renderSideView();
})();
