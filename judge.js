/*
 * FairTable judge flow appendix.
 * One click per step, sample data only, no sign in. Every step runs the
 * same pure core functions as the deal pages. Simulated steps are labelled
 * simulated. Nothing here claims official conformance, live A2A transport,
 * payment or escrow.
 */
(function () {
  "use strict";
  var core = window.FairTableCore;
  function el(id) { return document.getElementById(id); }
  function esc(value) {
    return String(value === null || value === undefined ? "" : value)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }
  function icon(name) {
    return '<svg aria-hidden="true"><use href="#icon-' + name + '"></use></svg>';
  }
  function traceHtml(trace, judgeStep) {
    var stepNumber = judgeStep === 2 ? 2 : 1;
    return '<ol class="trace-list">' + trace.map(function (step) {
      var tag = step.status === "done" ? "tag-ok" : step.status === "blocked" ? "tag-bad" : "tag-wait";
      var href = core.traceDeepLink("judge.html", step.key, { judgeStep: stepNumber });
      return '<li class="trace-step trace-' + esc(step.status) + '" id="step-' +
        stepNumber + '-trace-' + esc(step.key) + '" tabindex="-1">' +
        '<span class="trace-icon">' + icon(step.status === "done" ? "check" : step.status === "blocked" ? "cross" : "clock") + '</span>' +
        '<div><strong>' + esc(step.label) + ' <span class="tag ' + tag + '">' + esc(step.status) + '</span></strong>' +
        '<small>' + esc(step.mode) + (step.at ? ' · ' + esc(step.at) : ' · no timestamp yet') + '</small>' +
        '<p>' + esc(step.detail) + '</p>' +
        '<p><a class="trace-link" href="' + esc(href) + '">Link to this step</a></p></div></li>';
    }).join("") + '</ol>';
  }
  function applyTraceDeepLink() {
    var parsed = core.parseTraceDeepLink(window.location.href);
    document.querySelectorAll(".trace-target").forEach(function (node) {
      node.classList.remove("trace-target");
      node.removeAttribute("aria-current");
    });
    if (!parsed) return;
    var target = el(parsed.anchor);
    if (!target) return;
    target.classList.add("trace-target");
    target.setAttribute("aria-current", "true");
    target.scrollIntoView({ block: "center" });
  }
  function adversarialHtml(assessed) {
    return '<p><strong>' + assessed.refused + ' refused, ' + assessed.downgraded +
      ' downgraded, ' + assessed.labelled + ' accepted at an honest label.</strong> ' +
      esc(assessed.note) + '</p><ul class="adversarial-list">' + assessed.rows.map(function (row) {
        var tag = row.verdict === "refused" ? "tag-bad" : row.verdict === "downgraded" ? "tag-wait" : "tag-ok";
        return '<li><strong>' + esc(row.claim) + ' <span class="tag ' + tag + '">' + esc(row.verdict) +
          '</span> <span class="tag">' + esc(row.label) + '</span></strong>' +
          row.reasons.map(function (r) { return '<small>' + esc(r) + '</small>'; }).join("") + '</li>';
      }).join("") + '</ul>';
  }

  function step1() {
    var sample = core.judgeSample("deal");
    el("judge-step-1-output").innerHTML =
      '<p class="judge-result"><strong>Fair offer ' +
      esc(core.formatMoney(sample.result.offer, sample.result.currency)) +
      '</strong> inside both sealed sample mandates. Neither exact limit is shown. ' +
      'Deal sheet version ' + sample.sheet.version + ', fingerprint <span class="mono">' +
      esc(sample.sheet.fingerprint) + '</span>, status ' +
      esc(sample.sheet.status.replace("-", " ")) + '. Both people must approve the same fingerprint.</p>' +
      '<h3 class="subhead">Agent trace</h3>' + traceHtml(sample.trace, 1) +
      '<p class="trace-note">Discovery and consent are simulated sample steps in this tab. Evidence labels, terms checks and the arbiter are real deterministic code. On the Checks page the same sample seals mandates server side when the API is reachable.</p>';
    applyTraceDeepLink();
  }

  function step2() {
    var noDeal = core.judgeSample("no-deal");
    var missing = core.judgeSample("missing");
    el("judge-step-2-output").innerHTML =
      '<p class="judge-result"><strong>No deal.</strong> ' + esc(noDeal.result.reason) +
      ' The gap between the limits is not shown, and path suggestions change scope or rights, never hint at the gap.</p>' +
      traceHtml(noDeal.trace, 2) +
      '<p class="judge-result"><strong>Blocked before price.</strong> ' + esc(missing.result.reason) + '</p>' +
      '<ul class="adversarial-list">' + missing.checklist.blockers.map(function (b) {
        return '<li><strong>' + esc(b) + '</strong></li>';
      }).join("") + '</ul>' +
      '<p class="trace-note">Blocked term checks do not consume price attempts. Repeated identical price runs are refused by the probing budget, shown on the Checks page.</p>';
    applyTraceDeepLink();
  }

  function step3() {
    var sample = core.judgeSample("deal");
    var proof = sample.commitmentProof;
    var audit = core.verifyAuditDetailed(sample.audit);
    var tamper = core.tamperAuditCopy(sample.audit, 0);
    var receipt = core.buildReceipt(sample.sheet, sample.audit, sample.commitments,
      new Date().toISOString());
    var verified = core.verifyReceipt(receipt);
    el("judge-step-3-output").innerHTML =
      '<h3 class="subhead">Commitment proof</h3>' +
      '<p>Brand commitment<br><span class="mono hash-wrap">' + esc(proof.commitment) + '</span></p>' +
      '<p>' + icon("check") + ' Correct sample entry: <strong>' +
      (proof.correctEntry.match ? "match" : "mismatch") + '</strong>. ' + esc(proof.correctEntry.detail) + '</p>' +
      '<p>' + icon("cross") + ' Altered sample entry: <strong>' +
      (proof.alteredEntry.match ? "match" : "mismatch") + '</strong>. ' + esc(proof.alteredEntry.detail) + '</p>' +
      '<p class="trace-note">' + esc(proof.note) + ' Use the Audit page tool with your own figure and salt.</p>' +
      '<h3 class="subhead">Adversarial evidence</h3>' + adversarialHtml(sample.adversarial) +
      '<h3 class="subhead">Audit verify, tamper demo, receipt</h3>' +
      '<p><strong>Audit chain ' + (audit.ok ? "verified" : "broken") + '.</strong> ' +
      audit.count + ' events checked event by event: sequence, chain link, entry hash, timestamp and privacy. Head hash <span class="mono hash-wrap">' +
      esc(audit.head) + '</span></p>' +
      audit.rows.map(function (r) {
        return '<p>' + r.seq + '. ' + esc(r.type) + ': ' + (r.ok ? "verified" : "failed") + '. ' + esc(r.detail) + '</p>';
      }).join("") +
      '<p><strong>Tamper demo on a copy: ' +
      (tamper.verification.ok ? "not detected" : "detected at event " + tamper.tamperedSeq + ", chain broken") +
      '.</strong> The real audit still ' + (tamper.originalVerification.ok ? "verifies." : "does not verify.") + '</p>' +
      '<p><strong>Exported receipt ' + (verified.ok ? "verified" : "failed verification") + '.</strong></p>' +
      verified.checks.map(function (c) {
        return '<p>' + icon(c.ok ? "check" : "cross") + ' <strong>' + esc(c.name) + ':</strong> ' +
          (c.ok ? "pass" : "fail") + '. ' + esc(c.detail) + '</p>';
      }).join("") +
      '<p class="trace-note">The receipt holds the sheet, audit chain and commitments. No private mandate and no salt. Paste an exported receipt on the Audit page to verify it again locally.</p>';
  }

  [["judge-step-1", step1], ["judge-step-2", step2], ["judge-step-3", step3]].forEach(function (pair) {
    var button = el(pair[0]);
    if (button) button.addEventListener("click", pair[1]);
  });

  /* Deep links from Home run the named step once, so one click there is
     enough to see the result. */
  var hash = window.location.hash;
  var traceLink = core.parseTraceDeepLink(window.location.href);
  if (traceLink && traceLink.judgeStep === 2) step2();
  else if (traceLink) step1();
  else if (hash === "#step-1") step1();
  else if (hash === "#step-2") step2();
  else if (hash === "#step-3") step3();
  window.addEventListener("hashchange", function () {
    var parsed = core.parseTraceDeepLink(window.location.href);
    if (parsed && !el(parsed.anchor)) {
      if (parsed.judgeStep === 2) step2(); else step1();
    } else applyTraceDeepLink();
  });
})();
