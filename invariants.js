/*
 * FairTable adversarial corpus and capability URL demo.
 * The corpus runs the same pure core functions as the Node tests, live in
 * this browser. Capability tokens are bearer grants held in memory only
 * on this page. Nothing here claims official conformance, production
 * authentication, payment or escrow.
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

  function runCorpus() {
    var seed = parseInt(el("corpus-seed").value, 10);
    var cases = parseInt(el("corpus-cases").value, 10);
    var started = Date.now();
    var report = core.runAdversarialCorpus({
      seed: isFinite(seed) && seed > 0 ? seed : 20261223,
      casesPerInvariant: isFinite(cases) && cases > 0 ? Math.min(200, cases) : 36
    });
    var elapsed = Date.now() - started;
    el("corpus-output").innerHTML =
      '<div class="corpus-summary">' +
      '<article><strong>' + report.totalPassed + ' / ' + report.totalCases +
        '</strong><small>cases passed</small></article>' +
      '<article><strong>' + report.invariants.length +
        '</strong><small>invariants</small></article>' +
      '<article><strong>' + report.totalFailed +
        '</strong><small>failures</small></article>' +
      '<article><strong>' + elapsed + ' ms</strong><small>run live here</small></article>' +
      '</div>' +
      '<p>Seed <span class="mono">' + report.seed + '</span>. Corpus hash<br>' +
      '<span class="mono hash-wrap">' + esc(report.corpusHash) + '</span></p>' +
      '<ul class="adversarial-list">' + report.invariants.map(function (row) {
        var ok = row.failed === 0;
        return '<li><strong>' + esc(row.title) + ' <span class="tag ' +
          (ok ? "tag-ok" : "tag-bad") + '">' + row.passed + ' / ' + row.cases +
          (ok ? " pass" : " fail") + '</span></strong><small>' +
          esc(row.statement) + '</small></li>';
      }).join("") + '</ul>' +
      (report.failures.length
        ? '<p><strong>Failures.</strong> ' + report.failures.map(function (failure) {
            return esc(failure.invariant) + " case " + failure.caseIndex;
          }).join(", ") + '. Figures are withheld from this report.</p>'
        : '<p>' + icon("check") + ' <strong>No invariant failed on this corpus.</strong></p>') +
      '<p class="trace-note">' + esc(report.note) + '</p>';
  }
  if (el("run-corpus")) {
    el("run-corpus").addEventListener("click", runCorpus);
    runCorpus();
  }

  var currentToken = null;
  function capOut(html) { el("cap-output").innerHTML = html; }
  function showGrant(data, heading) {
    currentToken = data.token;
    el("cap-url").value = window.location.origin + window.location.pathname +
      "#cap=" + encodeURIComponent(data.token);
    var claims = data.claims || {};
    capOut('<p><strong>' + esc(heading) + '.</strong> Audience ' +
      esc(claims.aud) + ', subject ' + esc(claims.sub) + ', scopes ' +
      esc((claims.scopes || []).join(", ")) + ', expires ' +
      esc(new Date(claims.exp * 1000).toISOString()) +
      (claims.singleUse ? ", single use" : "") +
      (claims.parent ? ", narrowed from a parent grant" : "") +
      '.</p><p>' + esc(data.note || "") + '</p>' +
      '<p class="trace-note">Key ' + esc(data.keyId || "") + ', ' +
      esc(data.keySource || "") + '. The token stays in memory on this page.</p>');
  }
  async function capCall(payload) {
    var response = await fetch("api/capability", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    var data = await response.json();
    if (!response.ok || !data.ok) {
      throw new Error(data.error || (data.reasons || []).join(" ") ||
        "Capability request failed.");
    }
    return data;
  }
  function capFallback(error) {
    var claims = core.capabilityClaims({ aud: "creator", sub: "sample-deal",
      scopes: ["view:brief", "share:trace"], ttlSeconds: 900,
      jti: "cap-sample-model-only" });
    capOut('<p><strong>Server capability API unreachable here.</strong> ' +
      esc(error.message) + '</p><p>The claim model still reads: audience ' +
      esc(claims.aud) + ', subject ' + esc(claims.sub) + ', scopes ' +
      esc(claims.scopes.join(", ")) +
      '. No token was minted, because an unsigned grant proves nothing. ' +
      'Deploy the API or run it locally to mint, attenuate, consume and revoke for real.</p>');
  }
  function wire(id, fn) {
    if (el(id)) el(id).addEventListener("click", function () {
      fn().catch(capFallback);
    });
  }
  wire("cap-mint", async function () {
    showGrant(await capCall({ action: "mint", audience: "creator",
      subject: "sample-deal", scopes: ["view:brief", "share:trace"],
      ttlSeconds: 900, singleUse: true }), "Sample grant minted");
  });
  wire("cap-attenuate", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first.");
    showGrant(await capCall({ action: "attenuate", token: currentToken,
      scopes: ["view:brief"] }), "Child grant attenuated to view only");
  });
  wire("cap-verify", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first, or open a capability URL.");
    var data = await capCall({ action: "verify", token: currentToken,
      audience: "creator", subject: "sample-deal", requiredScope: "view:brief" });
    capOut('<p>' + icon("check") + ' <strong>Grant verifies.</strong> Scope view:brief ' +
      'for the creator audience on the sample deal, inside its expiry.</p>');
    return data;
  });
  wire("cap-consume", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first.");
    await capCall({ action: "consume", token: currentToken,
      audience: "creator", subject: "sample-deal", requiredScope: "view:brief" });
    capOut('<p><strong>Single use grant consumed.</strong> Verifying or consuming ' +
      'it again now fails closed in this server instance.</p>');
  });
  wire("cap-revoke", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first.");
    await capCall({ action: "revoke", token: currentToken });
    capOut('<p><strong>Grant revoked.</strong> Later verification fails closed ' +
      'in this server instance, even before expiry.</p>');
  });

  /* A capability URL opened directly: read the fragment, keep the token in
     memory, and offer verification. The token is never written to storage. */
  var fromUrl = core.parseCapabilityUrl(window.location.href);
  if (fromUrl.ok) {
    currentToken = fromUrl.token;
    el("cap-url").value = window.location.href;
    capOut('<p><strong>Capability link opened.</strong> ' + esc(fromUrl.reason) +
      ' Use Verify grant to check its scope, audience and expiry server side.</p>');
  } else if (/[?&]cap=/.test(window.location.search)) {
    capOut('<p><strong>Capability refused.</strong> ' + esc(fromUrl.reason) + '</p>');
  }
})();
