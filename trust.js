/* Trust Protocol panel. Uses FairTableCore public functions only. */
(function () {
  "use strict";
  var core = window.FairTableCore;
  if (!core) return;
  function el(id) { return document.getElementById(id); }
  function esc(v) {
    return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var brief = {
    deliverableCount: 5, deliverable: "short product clips", usageDays: 30,
    usageType: "Paid social", exclusivityDays: 14, sourceFilesRequired: true,
    revisions: 1, deadlineDays: 3
  };
  var offer = { evidence: [
    { claim: "Portfolio of product clips", label: "verified",
      url: "https://portfolio.creator.example/work", sourceType: "sample",
      ownership: "verified", checkedAt: "2026-12-23" },
    { claim: "Fast turnaround on past brand work", label: "supplied", url: "" }
  ]};
  var consent = core.createConsent(["negotiate", "share-public-terms"], "2027-01-11T17:00:00+01:00");

  function renderConsent() {
    var allowed = core.canAct(consent, "negotiate");
    el("consent-state").textContent = allowed
      ? "Consent active until 11 Jan 2027. Agent may negotiate and share public terms only. It may not sign or pay."
      : "Consent revoked or expired. Restricted agent actions are blocked. Public pages stay readable.";
    el("consent-revoke").disabled = !allowed;
    el("consent-restore").disabled = allowed;
  }
  function render() {
    var rows = core.counterfactuals(brief, 150000);
    el("counterfactual-list").innerHTML = rows.map(function (r) {
      return "<article><strong>" + esc(r.title) + "</strong><span>" +
        esc(core.formatMoney(r.illustrativePrice, "NGN")) + "</span><p>" + esc(r.detail) +
        "</p><small>" + esc(r.basis) + "</small></article>";
    }).join("");
    var fresh = offer.evidence.map(function (e) { return core.evidenceFreshness(e, "2026-12-23"); });
    el("freshness-list").innerHTML = fresh.map(function (f) {
      return "<li><strong>" + esc(f.claim) + "</strong> " + esc(f.label) +
        " · freshness " + f.index + "/100 · " + esc(f.state) + "</li>";
    }).join("");
    var explain = core.explainPrice(brief, offer, { outcome: "deal", offer: 150000 });
    el("explain-list").innerHTML = explain.publicFactors.map(function (f) {
      return "<li>" + esc(f) + "</li>";
    }).join("") + "<li>" + esc(explain.neverUsed) + "</li>";
    var checks = core.trustChecks({
      publicOutputClean: true, consentRevocable: true, evidenceHonest: true,
      dualApproval: true, auditVerified: true
    });
    el("trust-check-list").innerHTML = checks.map(function (c) {
      return "<li><span class=\"tag " + (c.pass ? "tag-ok" : "tag-wait") + "\">" +
        (c.pass ? "Pass" : "Not claimed") + "</span> <strong>" + esc(c.name) +
        "</strong><br><small>" + esc(c.detail) + "</small></li>";
    }).join("");
    var cards = [core.agentCard("brand"), core.agentCard("creator")];
    el("agent-card-list").innerHTML = cards.map(function (c) {
      return "<article><strong>" + esc(c.name) + "</strong><p>" + esc(c.protocol) +
        "</p><small>Never shares: " + esc(c.neverShares.join(", ")) +
        ". Human needed: " + esc(c.consequentialActionsNeedHuman.join(", ")) + ".</small></article>";
    }).join("");
    renderConsent();
  }
  el("consent-revoke").addEventListener("click", function () {
    consent = core.revokeConsent(consent, new Date().toISOString());
    renderConsent();
  });
  el("consent-restore").addEventListener("click", function () {
    consent = core.createConsent(["negotiate", "share-public-terms"], "2027-01-11T17:00:00+01:00");
    renderConsent();
  });
  render();
})();
