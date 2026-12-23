/*
 * FairTable adversarial corpus, race proofs and capability token lifecycle.
 * The corpus and race proofs run the same pure core functions as the Node
 * tests, live in this browser. Capability tokens are bearer credentials
 * held in memory only on this page, never stored and never written into
 * the lifecycle log. Claims read from a token payload stay unverified
 * until the server MAC check passes. Nothing here claims official
 * conformance, production authentication, payment or escrow.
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
  function downloadJson(name, data) {
    var blob = new Blob([JSON.stringify(data, null, 2)],
      { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  /* Corpus transparency. Summary counts, then per invariant detail a
     reader can audit: attack class, generator, oracle, what is not
     covered, coverage by attack class, reproduce steps and limits. The
     exported report carries a hash over itself and verifies in core. */
  var lastCorpusReport = null;
  var lastTransparency = null;
  function runCorpus() {
    var seed = parseInt(el("corpus-seed").value, 10);
    var cases = parseInt(el("corpus-cases").value, 10);
    var started = Date.now();
    var report = core.runAdversarialCorpus({
      seed: isFinite(seed) && seed > 0 ? seed : 20261223,
      casesPerInvariant: isFinite(cases) && cases > 0 ? Math.min(200, cases) : 36
    });
    var elapsed = Date.now() - started;
    lastCorpusReport = report;
    lastTransparency = core.corpusTransparencyReport(report);
    var verified = core.verifyCorpusTransparencyReport(lastTransparency);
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
          esc(row.statement) + '</small>' +
          '<details class="invariant-detail"><summary>How this invariant is tested</summary>' +
          '<small><strong>Attack class.</strong> ' + esc(row.attackClass) + '</small>' +
          '<small><strong>Generator.</strong> ' + esc(row.generator) + '</small>' +
          '<small><strong>Pass oracle.</strong> ' + esc(row.oracle) + '</small>' +
          '<small><strong>Not covered.</strong> ' + esc(row.notCovered) + '</small>' +
          '</details></li>';
      }).join("") + '</ul>' +
      (report.failures.length
        ? '<p><strong>Failures.</strong> ' + report.failures.map(function (failure) {
            return esc(failure.invariant) + " case " + failure.caseIndex;
          }).join(", ") + '. Figures are withheld from this report. Reproduce ' +
          'each failure from the seed above, so no private mandate is published.</p>'
        : '<p>' + icon("check") + ' <strong>No invariant failed on this corpus.</strong></p>') +
      '<p class="trace-note">' + esc(report.note) + '</p>';
    var classes = Object.keys(lastTransparency.coverageByAttackClass)
      .map(function (name) {
        return '<li><strong>' + esc(name) + '</strong><small>' +
          lastTransparency.coverageByAttackClass[name] +
          ' generated cases in this run.</small></li>';
      }).join("");
    el("corpus-transparency").innerHTML =
      '<h3>Corpus transparency</h3>' +
      '<p>Transparency report hash<br><span class="mono hash-wrap">' +
      esc(lastTransparency.reportHash) + '</span></p>' +
      '<p>' + icon(verified.ok ? "check" : "cross") +
      ' <strong>Export self check ' + (verified.ok ? "passes" : "fails") +
      '.</strong> Totals add up, every invariant is catalogued, and editing ' +
      'a count, seed or hash after export breaks the report hash.</p>' +
      '<p><strong>Coverage by attack class</strong></p>' +
      '<ul class="adversarial-list">' + classes + '</ul>' +
      '<p><strong>Reproduce it.</strong> ' +
      esc(lastTransparency.reproduce.browser) + ' In Node, run ' +
      '<span class="mono">' + esc(lastTransparency.reproduce.node) +
      '</span>. ' + esc(lastTransparency.reproduce.note) + '</p>' +
      '<p><strong>What this corpus does not cover</strong></p>' +
      '<ul class="adversarial-list">' + lastTransparency.notCovered.map(
        function (item) {
          return '<li><small>' + esc(item) + '</small></li>';
        }).join("") + '</ul>' +
      '<p class="trace-note">' + esc(lastTransparency.limits) + '</p>';
  }
  if (el("run-corpus")) {
    el("run-corpus").addEventListener("click", runCorpus);
    runCorpus();
  }
  if (el("export-corpus")) {
    el("export-corpus").addEventListener("click", function () {
      if (!lastTransparency) runCorpus();
      downloadJson("fairtable-corpus-transparency.json", lastTransparency);
    });
  }
  if (el("copy-corpus-hash")) {
    el("copy-corpus-hash").addEventListener("click", async function () {
      if (!lastCorpusReport) runCorpus();
      try {
        await navigator.clipboard.writeText(lastCorpusReport.corpusHash);
        el("copy-corpus-hash").textContent = "Corpus hash copied";
      } catch (e) {
        el("copy-corpus-hash").textContent = "Copy refused, hash is above";
      }
      setTimeout(function () {
        el("copy-corpus-hash").textContent = "Copy corpus hash";
      }, 2500);
    });
  }

  /* Race proofs. Every interleaving counted, naive counterexample kept. */
  var lastRaceReport = null;
  function runRaces() {
    var started = Date.now();
    var report = core.runRaceProofs();
    var elapsed = Date.now() - started;
    lastRaceReport = report;
    el("race-output").innerHTML =
      '<div class="corpus-summary">' +
      '<article><strong>' + report.totalInterleavings +
        '</strong><small>interleavings enumerated</small></article>' +
      '<article><strong>' + report.rows.length +
        '</strong><small>race proofs</small></article>' +
      '<article><strong>' + report.totalViolations +
        '</strong><small>violations</small></article>' +
      '<article><strong>' + elapsed + ' ms</strong><small>run live here</small></article>' +
      '</div>' +
      '<p>Proof hash<br><span class="mono hash-wrap">' +
      esc(report.proofHash) + '</span></p>' +
      '<ul class="adversarial-list">' + report.rows.map(function (row) {
        var ok = row.violations === 0;
        return '<li><strong>' + esc(row.title) + ' <span class="tag ' +
          (ok ? "tag-ok" : "tag-bad") + '">' + row.interleavings +
          ' interleavings, ' + row.violations + ' violations</span></strong>' +
          '<small>' + esc(row.statement) + '</small>' +
          '<small>' + esc(row.detail) + '</small></li>';
      }).join("") + '</ul>' +
      '<p>' + icon(report.totalViolations === 0 ? "check" : "cross") +
      ' <strong>Naive check then set double spends in ' +
      report.naiveConsume.violations + ' of ' +
      report.naiveConsume.interleavings +
      ' interleavings.</strong> The atomic synchronous claim used by the ' +
      'server has zero violations in every ordering above. That contrast ' +
      'is the proof, not a slogan.</p>' +
      '<p class="trace-note">' + esc(report.limits) + '</p>';
  }
  if (el("run-races")) {
    el("run-races").addEventListener("click", runRaces);
    runRaces();
  }
  if (el("export-races")) {
    el("export-races").addEventListener("click", function () {
      if (!lastRaceReport) runRaces();
      downloadJson("fairtable-race-proofs.json", lastRaceReport);
    });
  }

  /* Capability token lifecycle. State, countdown and an event log that
     never contains the token. Server answers drive terminal states, the
     pure lifecycle model in core decides what may happen next. */
  var currentToken = null;
  var lifecycle = null;
  var claimsVerified = false;
  var countdownTimer = null;
  function capOut(html) { el("cap-output").innerHTML = html; }
  function nowSeconds() { return Math.floor(Date.now() / 1000); }
  function renderLifecycle() {
    var badge = el("cap-state");
    var countdown = el("cap-countdown");
    var log = el("cap-lifecycle-log");
    if (!badge || !countdown || !log) return;
    if (!lifecycle) {
      badge.textContent = "no grant loaded";
      badge.className = "tag tag-wait";
      countdown.textContent = "";
      return;
    }
    var state = core.capabilityLifecycleState(lifecycle.claims, {
      nowSeconds: nowSeconds(), revoked: lifecycle.revoked,
      consumed: lifecycle.consumed });
    badge.textContent = state.state +
      (claimsVerified ? ", server verified" : ", claims unverified");
    badge.className = "tag " + (state.terminal ? "tag-bad"
      : state.canVerify ? "tag-ok" : "tag-wait");
    countdown.textContent = state.state === "expired"
      ? "expired " + new Date(lifecycle.claims.exp * 1000).toISOString()
      : state.secondsLeft + " seconds left, expires " +
        new Date(lifecycle.claims.exp * 1000).toISOString();
    log.innerHTML = lifecycle.history.slice().reverse().map(function (entry) {
      return '<li><strong>' + esc(entry.event) + '</strong> <span class="mono">' +
        esc(new Date(entry.atSeconds * 1000).toISOString()) + '</span>' +
        '<small>' + esc(entry.detail) + '</small></li>';
    }).join("");
  }
  function startCountdown() {
    if (countdownTimer) clearInterval(countdownTimer);
    countdownTimer = setInterval(function () {
      if (lifecycle) renderLifecycle();
    }, 1000);
  }
  function loadLifecycle(claims, event, detail, verified) {
    lifecycle = core.createCapabilityLifecycle(claims, {
      event: event, detail: detail, nowSeconds: nowSeconds() });
    claimsVerified = verified === true;
    renderLifecycle();
    startCountdown();
  }
  function applyLifecycle(event, detailOverride) {
    if (!lifecycle) return null;
    var result = core.applyCapabilityLifecycleEvent(lifecycle, event,
      { nowSeconds: nowSeconds() });
    if (result.record) lifecycle = result.record;
    if (detailOverride && result.ok && !result.duplicate &&
        lifecycle.history.length) {
      lifecycle.history[lifecycle.history.length - 1].detail = detailOverride;
    }
    renderLifecycle();
    return result;
  }
  function showGrant(data, heading, event) {
    currentToken = data.token;
    el("cap-url").value = window.location.origin + window.location.pathname +
      "#cap=" + encodeURIComponent(data.token);
    var claims = data.claims || {};
    loadLifecycle(claims, event || "minted",
      heading + ". Audience " + claims.aud + ", subject " + claims.sub +
      ", scopes " + (claims.scopes || []).join(", ") +
      (claims.singleUse ? ", single use" : "") +
      (claims.parent ? ", narrowed from a parent grant" : "") +
      ". Bearer link, share it like a key.", true);
    capOut('<p><strong>' + esc(heading) + '.</strong> Audience ' +
      esc(claims.aud) + ', subject ' + esc(claims.sub) + ', scopes ' +
      esc((claims.scopes || []).join(", ")) + ', expires ' +
      esc(new Date(claims.exp * 1000).toISOString()) +
      (claims.singleUse ? ", single use" : "") +
      (claims.parent ? ", narrowed from a parent grant" : "") +
      '.</p><p>' + esc(data.note || "") + '</p>' +
      '<p class="trace-note">Key ' + esc(data.keyId || "") + ', ' +
      esc(data.keySource || "") + '. The token stays in memory on this page. ' +
      'Lifecycle state and revocation controls are below.</p>');
  }
  async function capCall(payload) {
    var response = await fetch("api/capability", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    var data = await response.json();
    if (!response.ok || !data.ok) {
      var error = new Error(data.error || (data.reasons || []).join(" ") ||
        "Capability request failed.");
      error.data = data;
      throw error;
    }
    return data;
  }
  function capFallback(error) {
    if (currentToken && lifecycle) {
      capOut('<p><strong>Capability request refused or unreachable.</strong> ' +
        esc(error.message) + '</p><p>The lifecycle state below is the last ' +
        'state this page can prove. A refusal after revocation or ' +
        'consumption is the grant failing closed, which is the point.</p>');
      renderLifecycle();
      return;
    }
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
      ttlSeconds: 900, singleUse: true }), "Sample grant minted", "minted");
  });
  wire("cap-attenuate", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first.");
    var parentHistory = lifecycle ? lifecycle.history : [];
    showGrant(await capCall({ action: "attenuate", token: currentToken,
      scopes: ["view:brief"] }), "Child grant attenuated to view only",
      "attenuated");
    if (lifecycle) {
      lifecycle.history = parentHistory.concat(lifecycle.history);
      renderLifecycle();
    }
  });
  async function verifyCurrent() {
    var data = await capCall({ action: "verify", token: currentToken,
      audience: "creator", subject: "sample-deal",
      requiredScope: "view:brief" });
    claimsVerified = true;
    if (data.claims && (!lifecycle ||
        lifecycle.claims.jti !== data.claims.jti)) {
      loadLifecycle(data.claims, "verified",
        "Server MAC check passed. Claims are now verified, not just read from the payload.", true);
    } else {
      applyLifecycle("verify",
        "Server MAC check passed for scope view:brief, creator audience, sample deal, inside expiry.");
    }
    return data;
  }
  wire("cap-verify", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first, or open a capability URL.");
    await verifyCurrent();
    capOut('<p>' + icon("check") + ' <strong>Grant verifies.</strong> Scope view:brief ' +
      'for the creator audience on the sample deal, inside its expiry.</p>');
  });
  wire("cap-consume", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first.");
    await capCall({ action: "consume", token: currentToken,
      audience: "creator", subject: "sample-deal", requiredScope: "view:brief" });
    claimsVerified = true;
    applyLifecycle("consume",
      "Server consumed the single use grant. Verifying or consuming it again fails closed in this server instance.");
    capOut('<p><strong>Single use grant consumed.</strong> Verifying or consuming ' +
      'it again now fails closed in this server instance. Try Verify grant ' +
      'to watch it refuse.</p>');
  });
  async function revokeCurrent() {
    var data = await capCall({ action: "revoke", token: currentToken });
    claimsVerified = true;
    if (data.claims && (!lifecycle ||
        lifecycle.claims.jti !== data.claims.jti)) {
      loadLifecycle(data.claims, "loaded",
        "Grant loaded for revocation. Server claims accepted.", true);
    }
    applyLifecycle("revoke",
      "Server revoked this grant id. Later verification fails closed in this server instance, even before expiry. Revoking again changes nothing.");
    return data;
  }
  wire("cap-revoke", async function () {
    if (!currentToken) throw new Error("Mint a sample grant first, or load a token below.");
    await revokeCurrent();
    capOut('<p><strong>Grant revoked.</strong> Later verification fails closed ' +
      'in this server instance, even before expiry. Use Revoke, then verify ' +
      'it fails below for the full proof in one click.</p>');
  });
  wire("cap-revoke-verify", async function () {
    if (!currentToken) {
      throw new Error("Mint a sample grant first, or load a token below, then revoke it.");
    }
    await revokeCurrent();
    var refused = "";
    try {
      await verifyCurrent();
    } catch (error) {
      refused = error.message;
    }
    if (refused) {
      if (lifecycle) {
        lifecycle.history.push({ event: "verify refused",
          atSeconds: nowSeconds(),
          detail: "Verification after revocation refused by the server: " +
            refused });
      }
      capOut('<p>' + icon("check") + ' <strong>Revoked, and verification now ' +
        'fails.</strong> Server said: ' + esc(refused) + '</p><p>That refusal ' +
        'is the lifecycle working. Anyone still holding the link gets the ' +
        'same answer from this server instance until expiry would have ' +
        'ended it anyway.</p>');
    } else {
      capOut('<p><strong>Warning.</strong> Verification still passed after ' +
        'revocation. Do not trust this grant. A second server instance ' +
        'without the revocation record is the likely cause in production, ' +
        'which is why the revocation store must be shared.</p>');
    }
    renderLifecycle();
  });
  if (el("cap-load")) {
    el("cap-load").addEventListener("click", function () {
      var parsed = core.parseCapabilityTokenInput(el("cap-paste").value);
      if (!parsed.ok) {
        capOut('<p><strong>Token refused.</strong> ' + esc(parsed.reason) + '</p>');
        return;
      }
      currentToken = parsed.token;
      el("cap-paste").value = "";
      el("cap-url").value = window.location.origin +
        window.location.pathname + "#cap=" + encodeURIComponent(parsed.token);
      if (parsed.claims) {
        loadLifecycle(parsed.claims, "loaded",
          parsed.reason + " Audience " + parsed.claims.aud + ", subject " +
          parsed.claims.sub + ", scopes " + parsed.claims.scopes.join(", ") +
          ". Verify or revoke to get a server answer.", false);
      } else {
        lifecycle = null;
        renderLifecycle();
      }
      capOut('<p><strong>Token loaded into memory.</strong> ' +
        esc(parsed.reason) + ' The paste box was cleared. Verify grant for ' +
        'the server MAC check, or revoke it below.</p>');
    });
  }
  if (el("cap-clear")) {
    el("cap-clear").addEventListener("click", function () {
      var wasRevoked = lifecycle && lifecycle.revoked;
      currentToken = null;
      lifecycle = null;
      claimsVerified = false;
      el("cap-url").value = "";
      el("cap-paste").value = "";
      if (window.history && window.history.replaceState) {
        window.history.replaceState(null, "",
          window.location.pathname + window.location.search);
      }
      el("cap-lifecycle-log").innerHTML =
        '<li><strong>Token cleared from this page.</strong><small>' +
        (wasRevoked
          ? "The grant was revoked before clearing, so other holders of the link also fail verification in this server instance."
          : "Clearing is not revoking. Anyone else holding the link can still use its scope until expiry, consumption or revocation. Revoke first when that matters.") +
        '</small></li>';
      renderLifecycle();
      capOut('<p><strong>Token cleared.</strong> It is gone from page memory, ' +
        'the paste box and the address bar fragment. ' +
        (wasRevoked ? "It was already revoked." :
          "It was not revoked by clearing.") + '</p>');
    });
  }

  /* A capability URL opened directly: read the fragment, keep the token in
     memory, show its unverified claims in the lifecycle, and offer server
     verification or revocation. The token is never written to storage. */
  var fromUrl = core.parseCapabilityUrl(window.location.href);
  if (fromUrl.ok) {
    currentToken = fromUrl.token;
    el("cap-url").value = window.location.href;
    var parsedUrl = core.parseCapabilityTokenInput(window.location.href);
    if (parsedUrl.claims) {
      loadLifecycle(parsedUrl.claims, "loaded",
        "Capability link opened. " + parsedUrl.reason, false);
    }
    capOut('<p><strong>Capability link opened.</strong> ' + esc(fromUrl.reason) +
      ' Use Verify grant to check its scope, audience and expiry server ' +
      'side, or revoke it below if this link should die now.</p>');
  } else if (/[?&]cap=/.test(window.location.search)) {
    capOut('<p><strong>Capability refused.</strong> ' + esc(fromUrl.reason) + '</p>');
  }
})();
