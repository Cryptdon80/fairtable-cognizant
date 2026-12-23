(function () {
  "use strict";
  var core = window.FairTableCore;
  function el(id) { return document.getElementById(id); }
  var consent = core.createConsent([], new Date(Date.now() + 3600000).toISOString());
  var peerWindow = null, peerOrigin = null, incoming = null;
  var role = new URLSearchParams(location.search).get("role");
  function log(label, data) {
    el("peer-log").textContent += "\n\n" + label + "\n" + JSON.stringify(data, null, 2);
  }
  el("peer-log").textContent = "Waiting.";
  if (role === "creator") el("creator-role").hidden = false;

  el("peer-discover").addEventListener("click", async function () {
    var url = el("peer-manifest-url").value.trim();
    el("peer-status").textContent = "Discovering agent manifest.";
    try {
      var response = await fetch(url);
      if (!response.ok) throw new Error("manifest not reachable");
      var manifest = await response.json();
      el("peer-status").textContent = "Agent discovered. No brief sent yet. Consent still required.";
      log("Discovered manifest from " + url, manifest);
    } catch (e) {
      el("peer-status").textContent = "Discovery failed. Check the manifest URL and its CORS headers. No brief was sent.";
    }
  });

  el("peer-revoke").addEventListener("click", function () {
    consent = core.revokeConsent(consent, new Date().toISOString());
    el("peer-consent").checked = false;
    el("peer-status").textContent = "Consent revoked. Peer exchange is blocked.";
    log("Consent revoked", { canSharePublicTerms: core.canAct(consent, "share-public-terms") });
  });

  el("peer-connect").addEventListener("click", function () {
    if (el("peer-consent").checked) {
      consent = core.createConsent(["share-public-terms"], new Date(Date.now() + 3600000).toISOString());
    }
    var brief = { title: "Five product clips for a skincare launch", deliverableCount: 5,
      deliverable: "short product clips", format: "Vertical 9:16", captions: true,
      deadlineDays: 3, revisions: 1, usageDays: 30, usageType: "Paid social",
      exclusivityDays: 14, sourceFilesRequired: true, feedbackDays: 2, cancellationRequired: true };
    var built = core.createPeerRequest(brief, consent, new Date().toISOString());
    if (!built.ok) { el("peer-status").textContent = built.reason; return; }
    var target = new URL(el("peer-page-url").value.trim(), location.href);
    peerOrigin = target.origin;
    peerWindow = window.open(target.href, "fairtable-creator-peer", "width=520,height=760");
    if (!peerWindow) { el("peer-status").textContent = "Peer window was blocked. Allow popups for this exchange."; return; }
    el("peer-status").textContent = peerOrigin === location.origin
      ? "Same origin demo peer opened. Host it separately for an independent agent proof."
      : "Independent peer opened at " + peerOrigin + ". Waiting for creator approval.";
    log("Public brief request sent to " + peerOrigin, built.request);
    var tries = 0;
    var timer = setInterval(function () {
      tries += 1;
      if (peerWindow.closed || tries > 20) { clearInterval(timer); return; }
      peerWindow.postMessage(built.request, peerOrigin);
    }, 500);
    window.__fairtablePeerTimer = timer;
  });

  window.addEventListener("message", function (event) {
    var data = event.data || {};
    if (role === "creator" && data.protocol === "fairtable-peer-v1" && data.type === "public-brief") {
      incoming = { origin: event.origin, source: event.source, request: data };
      el("creator-role").hidden = false;
      el("creator-request").textContent = "Public brief received from " + event.origin +
        ": " + data.brief.title + ". No private mandate was requested.";
      el("creator-approve").disabled = false;
      log("Public brief received from " + event.origin, data);
      return;
    }
    if (data.protocol === "fairtable-peer-v1" && data.type === "public-offer") {
      if (peerOrigin && event.origin !== peerOrigin) {
        el("peer-status").textContent = "Rejected a peer reply from an unexpected origin.";
        return;
      }
      clearInterval(window.__fairtablePeerTimer);
      var checked = core.validatePeerResponse(data);
      el("peer-status").textContent = checked.ok
        ? "Creator public offer received and validated. Private mandates were not exchanged."
        : checked.reason;
      log("Creator reply from " + event.origin, data);
    }
  });

  el("creator-approve").addEventListener("click", function () {
    if (!incoming) return;
    var response = { protocol: "fairtable-peer-v1", type: "public-offer",
      offer: { creatorName: "Sample creator", service: "Short product clips with captions",
        deliverableCount: 5, format: "Vertical 9:16", captions: true, deliveryDays: 3,
        revisions: 1, usageDays: 30, usageType: "Paid social", exclusivityDays: 14,
        sourceFilesIncluded: true, feedbackDays: 2,
        cancellationTerms: "Either side may cancel before work starts. Completed milestones stay payable.",
        milestones: [{ label: "On approval", percent: 40 }, { label: "On delivery", percent: 60 }],
        evidence: [{ claim: "Portfolio of product clips", label: "linked",
          url: "https://example.com/portfolio", sourceType: "sample", ownership: "unverified" }] } };
    incoming.source.postMessage(response, incoming.origin);
    el("peer-status").textContent = "Public offer sent to " + incoming.origin + ".";
    log("Public offer sent", response);
  });
})();
