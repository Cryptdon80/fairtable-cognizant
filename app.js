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
    sideView: "creator"
  };

  var EVIDENCE = [
    { claim: "Portfolio of product clips", label: "verified", url: "https://example.com/portfolio" },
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
      usageType: text("brief-usage-type")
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
      milestones: MILESTONES,
      evidence: EVIDENCE
    };
  }

  function log(type, summary) {
    state.audit = core.appendAudit(state.audit, { type: type, summary: summary });
    renderAudit();
  }

  function renderAudit() {
    var list = el("audit-list");
    if (state.audit.length === 0) {
      list.innerHTML = '<li class="audit-empty">No steps yet. Load a sample or fill the brief, then run the checks.</li>';
      return;
    }
    list.innerHTML = state.audit.map(function (entry) {
      return "<li><span class=\"seq\">" + entry.seq + "</span><div><strong>" +
        esc(entry.summary) + "</strong><small>" + esc(entry.type) + "</small></div></li>";
    }).join("");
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

  function renderResult(result, attemptsUsed) {
    var box = el("arbiter-result");
    box.hidden = false;
    box.className = "arbiter arbiter-" + result.outcome;

    if (result.outcome === "deal") {
      box.innerHTML =
        '<p class="kicker">Arbiter result. Fair offer</p>' +
        '<p class="price">' + esc(core.formatMoney(result.offer, result.currency)) + "</p>" +
        "<p>" + esc(result.reason) + " The figure sits inside both private mandates and is rounded to a coarse band, so neither exact limit can be read back from it. Review the deal sheet below before approving.</p>";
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

    if (attemptsUsed) {
      el("attempt-note").textContent =
        "Runs used on these exact terms: " + attemptsUsed + " of " + core.MAX_ATTEMPTS_PER_TERMS +
        ". Identical terms can be run at most " + core.MAX_ATTEMPTS_PER_TERMS +
        " times, so neither side can probe for the other limit.";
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
      ["Milestones", sheet.milestones.map(function (m) {
        return m.label + ": " + m.percent + " percent, " + core.formatMoney(m.amount, sheet.currency);
      }).join(". ")],
      ["Evidence", sheet.evidence.map(function (entry) {
        return entry.claim + " (" + entry.label + ")";
      }).join(". ")]
    ];

    var decisionHtml = "";
    if (sheet.status === "approved") {
      decisionHtml = '<div class="decision decision-approved">' + icon("check") +
        "<span>Approved by the brand for deal sheet version " + sheet.version +
        ", fingerprint " + esc(sheet.fingerprint) +
        ". This records the agreement to these exact terms. No money has moved.</span></div>";
    } else if (sheet.status === "rejected") {
      decisionHtml = '<div class="decision decision-rejected">' + icon("cross") +
        "<span>Rejected by the brand. Deal sheet version " + sheet.version +
        " is closed. Change a term and run again to issue a new version.</span></div>";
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
    el("approve-sheet").disabled = decided;
    el("reject-sheet").disabled = decided;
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

    var run = core.runNegotiation(state.negotiation, brief, offer, {
      buyerMax: num("buyer-max"),
      sellerMin: num("seller-min"),
      currency: "NGN"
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

    renderResult(run.result, run.attemptsUsed);

    if (run.result.outcome === "deal") {
      log("arbiter", "Deterministic arbiter returned a fair offer of " +
        core.formatMoney(run.result.offer, run.result.currency) + ".");
      var built = core.buildDealSheet(brief, offer, run.result, state.sheetVersion + 1);
      if (built.ok) {
        if (built.sheet.fingerprint !== state.lastSheetFingerprint) {
          state.sheetVersion += 1;
          built.sheet.version = state.sheetVersion;
          state.lastSheetFingerprint = built.sheet.fingerprint;
        } else {
          built.sheet.version = state.sheetVersion;
        }
        state.sheet = built.sheet;
        log("deal sheet", "Deal sheet version " + state.sheet.version +
          " issued, fingerprint " + state.sheet.fingerprint + ". Waiting for human decision.");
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

  function decide(decision) {
    if (!state.sheet) return;
    var outcome = core.decideDealSheet(state.sheet, decision, "brand");
    if (!outcome.ok) return;
    state.sheet = outcome.sheet;
    log("human decision", "Brand " + decision + " deal sheet version " +
      state.sheet.version + ", fingerprint " + state.sheet.fingerprint + ".");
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

    setField("offer-name", "Sample creator");
    setField("offer-service", "Short product clips with captions");
    setField("offer-count", 5);
    setField("offer-format", "Vertical 9:16");
    setField("offer-delivery", 3);
    setField("offer-revisions", 1);
    setField("offer-usage-days", 30);
    setField("offer-usage-type", "Paid social");
    el("offer-captions").checked = true;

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
    el("checklist-wrap").hidden = true;
    el("arbiter-result").hidden = true;
    el("attempt-note").textContent =
      "Identical terms can be run at most 3 times, so neither side can probe for the other side limit.";
    renderSheet(null);
    renderAudit();
    renderSideView();
  }

  el("preset-deal").addEventListener("click", function () { loadSample("deal"); });
  el("preset-no-deal").addEventListener("click", function () { loadSample("no-deal"); });
  el("preset-missing").addEventListener("click", function () { loadSample("missing"); });
  el("run-negotiation").addEventListener("click", runNegotiation);
  el("reset-run").addEventListener("click", resetRun);
  el("approve-sheet").addEventListener("click", function () { decide("approved"); });
  el("reject-sheet").addEventListener("click", function () { decide("rejected"); });
  el("tab-creator").addEventListener("click", function () { setSideView("creator"); });
  el("tab-brand").addEventListener("click", function () { setSideView("brand"); });

  ["brief-title", "brief-count", "brief-deliverable", "brief-format", "brief-deadline",
   "brief-revisions", "brief-usage-days", "brief-usage-type", "brief-captions",
   "offer-name", "offer-service", "offer-count", "offer-format", "offer-delivery",
   "offer-revisions", "offer-usage-days", "offer-usage-type", "offer-captions"
  ].forEach(function (id) {
    el(id).addEventListener("input", renderSideView);
    el(id).addEventListener("change", renderSideView);
  });

  renderAudit();
  renderSideView();
})();
