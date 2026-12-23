/*
 * FairTable verify page: independent verifier bundle, public key and
 * JWKS, payment attestation prepared not settled, and property fuzz.
 * The sample deal uses disclosed sample data and sample approvals in
 * this tab. Signing and the public key need the serverless API. In a
 * static preview those calls fail honestly and the bundle stays
 * unsigned and labelled. Nothing here claims official conformance,
 * signer identity without a pin, or settlement.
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
  function checkList(checks) {
    return '<ul class="adversarial-list">' + checks.map(function (check) {
      return '<li><strong>' + (check.ok ? "Pass" : "Fail") + ": " +
        esc(check.name) + '</strong><small>' + esc(check.detail) +
        '</small></li>';
    }).join("") + "</ul>";
  }
  function copyText(text, done) {
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      document.body.appendChild(area);
      area.select();
      try { document.execCommand("copy"); } catch (e) { /* shown instead */ }
      area.remove();
      done();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else fallback();
  }

  /* Sample bundle. Both sample approvals bind the same fingerprint,
     then the payment attestation is prepared from the approved sheet. */
  var sample = core.judgeSample("deal");
  var approvedSheet = core.decideDealSheet(
    core.decideDealSheet(sample.sheet, "approved", "brand").sheet,
    "approved", "creator").sheet;
  var sampleAudit = sample.audit.slice();
  var nowIso = new Date().toISOString();
  sampleAudit = core.appendAudit(sampleAudit, { at: nowIso,
    type: "approval",
    summary: "Sample brand and sample creator approved sheet fingerprint " +
      approvedSheet.fingerprint + " in this tab." });
  var receipt = core.buildReceipt(approvedSheet, sampleAudit,
    sample.commitments, nowIso);
  var state = { attestation: null, signedManifest: null,
    publicKey: null, bundle: null, fuzzReport: null, checkpoint: null };

  function rebuildBundle() {
    state.bundle = core.buildVerificationBundle({
      receipt: receipt,
      signedManifest: state.signedManifest,
      paymentAttestation: state.attestation,
      publicKey: state.publicKey });
    var verified = core.verifyVerificationBundle(state.bundle);
    el("bundle-output").innerHTML =
      '<p class="judge-result"><strong>Sample bundle ' +
      (state.signedManifest ? "signed and " : "unsigned, ") +
      (verified.ok ? "structurally verified in this browser." :
        "failed structural verification.") + '</strong> Sheet ' +
      esc(approvedSheet.fingerprint) + ", price " +
      esc(core.formatMoney(approvedSheet.price, approvedSheet.currency)) +
      ", audit events " + sampleAudit.length +
      (state.signedManifest
        ? ", kid " + esc(state.signedManifest.kid || "") + "."
        : ". Sign it with the server reachable to add the Ed25519 signature and JWKS.") +
      '</p>' + checkList(verified.checks) +
      '<p class="trace-note">Bundle hash <span class="mono hash-wrap">' +
      esc(state.bundle.bundleHash) + '</span>. Download it and run ' +
      '<code>node verifier/verify.mjs fairtable-verification-bundle.json</code> ' +
      'offline. The verifier imports no FairTable code.</p>';
    return verified;
  }

  function preparePayment() {
    var rail = el("payment-rail").value;
    var prepared = core.buildPaymentAttestation({ sheet: approvedSheet,
      rail: rail, preparedAt: new Date().toISOString() });
    if (!prepared.ok) {
      el("payment-output").innerHTML = '<p class="judge-result"><strong>Not prepared.</strong> ' +
        esc(prepared.reason) + "</p>";
      return;
    }
    state.attestation = prepared.attestation;
    var attestation = state.attestation;
    var verified = core.verifyPaymentAttestation(attestation,
      { sheet: approvedSheet });
    el("payment-transfer-id").value = attestation.transfer_id;
    el("payment-deep-link").href = attestation.deepLink;
    el("payment-output").innerHTML =
      '<p class="judge-result"><strong>Prepared, not settled.</strong> ' +
      esc(attestation.rail.name) + ", total " +
      esc(core.formatMoney(attestation.totalAmount, attestation.currency)) +
      ". Memo: <span class=\"mono hash-wrap\">" + esc(attestation.memo) +
      "</span></p>" +
      '<ul class="adversarial-list">' +
      attestation.milestones.map(function (milestone) {
        return "<li><strong>" + esc(milestone.label) + ": " +
          esc(core.formatMoney(milestone.amount, milestone.currency)) +
          " (" + milestone.percent + "%)</strong><small>Memo " +
          esc(milestone.memo) + ". Status prepared, not settled.</small></li>";
      }).join("") + "</ul>" +
      checkList(verified.checks) +
      '<p class="trace-note">' + esc(attestation.rail.instruction) +
      " Deep link <a href=\"" + esc(attestation.deepLink) + "\">" +
      esc(attestation.deepLink) + "</a>. No account details collected. " +
      "FairTable has not initiated or confirmed any payment.</p>";
    rebuildBundle();
  }

  function renderPublicKey(info) {
    state.publicKey = info;
    var jwksCheck = core.validateJwks(info.jwks, info.publicKeyFingerprint);
    el("public-key-output").innerHTML =
      '<p class="judge-result"><strong>' +
      (info.keySource === "ephemeral-prototype"
        ? "Ephemeral prototype key." : "Configured audit key.") +
      '</strong> Fingerprint and JWKS kid <span class="mono hash-wrap">' +
      esc(info.publicKeyFingerprint) + "</span></p>" +
      checkList(jwksCheck.checks) +
      '<pre class="peer-log">' + esc(JSON.stringify(info.jwks, null, 2)) +
      "</pre>" +
      '<p class="trace-note">' + esc(info.note || "") +
      ' Pin the fingerprint through a channel you already trust, then run the verifier with <code>--pin</code>.</p>';
  }
  function publicKeyUnavailable(detail) {
    el("public-key-output").innerHTML =
      '<p class="judge-result"><strong>Public key endpoint not reachable here.</strong> ' +
      esc(detail) + '</p><p class="trace-note">In a static preview ' +
      'api/public-key and .well-known/jwks.json have no serverless function behind them. ' +
      'After deployment they publish the PEM, fingerprint, kid and JWKS. ' +
      'Nothing is claimed as fetched or pinned until that response arrives.</p>';
  }
  function fetchPublicKey() {
    return fetch("api/public-key", { headers: { accept: "application/json" } })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (info) {
        if (!info || !info.jwks) throw new Error("unexpected response");
        renderPublicKey(info);
        rebuildBundle();
        return info;
      })
      .catch(function (error) {
        publicKeyUnavailable("The fetch failed (" + error.message + ").");
        return null;
      });
  }
  function signSample() {
    el("bundle-output").innerHTML =
      '<p class="judge-result">Signing the sample manifest on the server, then verifying it in this browser.</p>';
    return fetch("api/audit-manifest", { method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "sign", sheet: approvedSheet,
        audit: sampleAudit, commitments: sample.commitments }) })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (envelope) {
        if (!envelope || !envelope.ok) throw new Error("signing refused");
        state.signedManifest = envelope;
        return fetchPublicKey().then(function () {
          var pin = state.publicKey
            ? state.publicKey.publicKeyFingerprint : null;
          return window.FairTableVerifyManifest
            .verifySignedManifestClient(envelope,
              pin ? { pinnedFingerprint: pin } : {})
            .then(function (result) {
              rebuildBundle();
              el("bundle-output").insertAdjacentHTML("beforeend",
                '<p class="judge-result"><strong>Browser signature check: ' +
                esc(result.status) + ".</strong> " + esc(result.detail) +
                "</p>" + checkList(result.checks));
            });
        });
      })
      .catch(function (error) {
        state.signedManifest = null;
        rebuildBundle();
        el("bundle-output").insertAdjacentHTML("beforeend",
          '<p class="trace-note"><strong>Signing not reachable here (' +
          esc(error.message) + ').</strong> The bundle above stays unsigned ' +
          'and labelled. Deploy the serverless API, sign again, then verify ' +
          'offline with the independent verifier.</p>');
      });
  }

  function verifyPasted() {
    var text = el("bundle-paste").value.trim();
    if (!text) {
      el("bundle-paste-output").innerHTML =
        '<p class="judge-result">Paste JSON first.</p>';
      return;
    }
    var parsed;
    try { parsed = JSON.parse(text); } catch (e) {
      el("bundle-paste-output").innerHTML =
        '<p class="judge-result"><strong>Not JSON.</strong> Nothing was verified.</p>';
      return;
    }
    var result;
    if (parsed.kind === "fairtable-verification-bundle-v1") {
      result = core.verifyVerificationBundle(parsed);
    } else if (parsed.kind === "fairtable-receipt-v1") {
      result = core.verifyReceipt(parsed);
    } else if (parsed.kind === "fairtable-payment-attestation-v1") {
      result = core.verifyPaymentAttestation(parsed, {});
    } else if (parsed.kind === "fairtable-signed-audit-manifest-v1") {
      window.FairTableVerifyManifest.verifySignedManifestClient(parsed, {})
        .then(function (clientResult) {
          el("bundle-paste-output").innerHTML =
            '<p class="judge-result"><strong>' + esc(clientResult.status) +
            ".</strong> " + esc(clientResult.detail) + "</p>" +
            checkList(clientResult.checks);
        });
      return;
    } else {
      el("bundle-paste-output").innerHTML =
        '<p class="judge-result"><strong>Unknown kind.</strong> Expected a bundle, receipt, signed manifest or payment attestation.</p>';
      return;
    }
    el("bundle-paste-output").innerHTML =
      '<p class="judge-result"><strong>' +
      (result.ok ? "Verified in this browser." : "Failed verification.") +
      '</strong> For a fully independent check, run verifier/verify.mjs offline.</p>' +
      checkList(result.checks);
  }

  /* Fuzz report page. Committed report first, live chunked run second,
     so the page never freezes and progress is always visible. */
  function renderFuzzReport(report, run, source) {
    state.fuzzReport = report;
    var verified = core.verifyPropertyFuzzReport(report);
    el("summary-checks").textContent =
      report.totalChecks.toLocaleString("en-NG");
    el("fuzz-output").innerHTML =
      '<div class="corpus-summary">' +
      "<article><strong>" + report.configs.toLocaleString("en-NG") +
      "</strong><small>configs, seed " + report.seed + "</small></article>" +
      "<article><strong>" + report.totalPassed.toLocaleString("en-NG") +
      " / " + report.totalChecks.toLocaleString("en-NG") +
      "</strong><small>property checks passed</small></article>" +
      "<article><strong>" + report.totalFailed +
      "</strong><small>failures</small></article>" +
      "<article><strong>" + report.outcomes.deal.toLocaleString("en-NG") +
      "</strong><small>deals, " + report.outcomes["no-deal"].toLocaleString("en-NG") +
      " no deal, " + report.outcomes.blocked.toLocaleString("en-NG") +
      " blocked</small></article></div>" +
      '<ul class="adversarial-list">' +
      report.properties.map(function (row) {
        return "<li><strong>" + esc(row.key) + ": " +
          row.passed.toLocaleString("en-NG") + " / " +
          row.cases.toLocaleString("en-NG") + "</strong><small>" +
          esc(row.title) + ". " + row.failed + " failed.</small></li>";
      }).join("") + "</ul>" +
      '<p class="trace-note">' + esc(source) +
      (run ? " Command <code>" + esc(run.command) + "</code>, node " +
        esc(run.node) + ", " + run.durationMs + " ms, started " +
        esc(run.startedAt) + "." : "") +
      ' Report hash <span class="mono hash-wrap">' + esc(report.reportHash) +
      "</span>, self hash " + (verified.ok ? "verifies" : "does not verify") +
      ". " + esc(report.limits) + "</p>";
  }
  function loadCommittedFuzz() {
    fetch("reports/fuzz-report.json",
      { headers: { accept: "application/json" } })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (data) {
        renderFuzzReport(data.report || data, data.run || null,
          "Committed CI report from reports/fuzz-report.json, log in reports/fuzz.log.");
      })
      .catch(function () {
        el("fuzz-output").innerHTML =
          '<p class="trace-note">Committed fuzz report could not be fetched here. ' +
          'Run <code>npm run fuzz</code> for 10,000 configs with seed 20261224, ' +
          'or run it live in this browser above. No result is claimed until a report loads or a run finishes.</p>';
      });
  }
  function runFuzzLive() {
    var button = el("run-fuzz");
    button.disabled = true;
    var seed = 20261224, total = 10000, chunk = 500;
    var properties = {};
    core.FUZZ_PROPERTIES.forEach(function (property) {
      properties[property.key] = { key: property.key, title: property.title,
        cases: 0, passed: 0, failed: 0 };
    });
    var outcomes = { deal: 0, "no-deal": 0, blocked: 0, invalid: 0 };
    var failures = [];
    var started = Date.now();
    function step(startIndex) {
      var part = core.runPropertyFuzz({ seed: seed,
        configs: Math.min(chunk, total - startIndex),
        startIndex: startIndex });
      part.properties.forEach(function (row) {
        properties[row.key].cases += row.cases;
        properties[row.key].passed += row.passed;
        properties[row.key].failed += row.failed;
      });
      Object.keys(outcomes).forEach(function (key) {
        outcomes[key] += part.outcomes[key];
      });
      failures = failures.concat(part.failures).slice(0, 5);
      var done = Math.min(total, startIndex + chunk);
      el("fuzz-progress").textContent =
        "Running in this browser: " + done.toLocaleString("en-NG") +
        " / 10,000 configs.";
      if (done < total) {
        setTimeout(function () { step(done); }, 0);
        return;
      }
      var rows = core.FUZZ_PROPERTIES.map(function (property) {
        return properties[property.key];
      });
      var report = { kind: "fairtable-property-fuzz-report-v1", seed: seed,
        startIndex: 0, configs: total, outcomes: outcomes,
        properties: rows,
        totalChecks: rows.reduce(function (s, r) { return s + r.cases; }, 0),
        totalPassed: rows.reduce(function (s, r) { return s + r.passed; }, 0),
        totalFailed: rows.reduce(function (s, r) { return s + r.failed; }, 0),
        failures: failures,
        reproduce: { browser: "Open verify.html#fuzz and run 10,000 configs with seed " + seed + ".",
          node: "npm run fuzz",
          ci: ".github/workflows/fairtable.yml runs npm test and npm run fuzz and uploads the fuzz log and report." },
        limits: "Generated configs only. Passing is evidence about these 10000 configs and the named properties, not a proof about every input, not official conformance, and not a payment or settlement claim." };
      report.reportHash = core.sha256Hex(core.canonicalJson(report));
      el("fuzz-progress").textContent =
        "Live run finished in " + (Date.now() - started) + " ms in this browser.";
      renderFuzzReport(report, null,
        "Live browser run, chunked so the page stays responsive.");
      button.disabled = false;
    }
    step(0);
  }


  /* Tamper toggle demo and prepared transparency anchor. Both run on
     the disclosed sample record. Tampering edits copies only. The
     anchor payload is prepared locally and never published here. */
  var sampleManifest = core.buildAuditManifest({ sheet: approvedSheet,
    audit: sampleAudit, commitments: sample.commitments, issuedAt: nowIso });
  function renderTamper() {
    var result = core.tamperDemoState(
      { sheet: approvedSheet, audit: sampleAudit, manifest: sampleManifest },
      { audit: el("tamper-audit").checked,
        manifest: el("tamper-manifest").checked,
        deal: el("tamper-deal").checked });
    el("tamper-output").innerHTML =
      '<p class="tamper-verdict ' + (result.ok ? "verdict-pass" : "verdict-fail") +
      '"><strong>Verification ' + result.status + ".</strong> " +
      (result.ok
        ? "No toggle is on. Audit, manifest and deal sheet all match their stored hashes."
        : "A tampered copy failed verification. Turn its toggle off and it passes again.") +
      '</p><ul class="adversarial-list">' + result.rows.map(function (row) {
        return '<li class="' + (row.ok ? "row-pass" : "row-fail") + '"><strong>' +
          row.status + ": " + esc(row.label) + "</strong>" +
          (row.tampered
            ? "<small>Tampered copy: " + esc(row.changedField) + " was edited.</small>"
            : "<small>Untouched copy.</small>") +
          "<small>" + esc(row.detail) + "</small>" +
          '<small>Stored hash <span class="mono hash-wrap">' + esc(row.expectedHash) +
          '</span></small><small>Recomputed hash <span class="mono hash-wrap">' +
          esc(row.actualHash) + "</span></small>" +
          (row.expectedHash === row.actualHash
            ? "<small>Hashes match.</small>"
            : '<small class="import-error">Hash mismatch. Stored and recomputed hashes differ.</small>') +
          "</li>";
      }).join("") + '</ul><p class="trace-note">' + esc(result.limits) + "</p>";
    return result;
  }
  function renderAnchor() {
    state.checkpoint = core.buildTransparencyCheckpoint({
      audit: sampleAudit, sheet: approvedSheet, issuedAt: new Date().toISOString() });
    var checkpoint = state.checkpoint;
    var verified = core.verifyTransparencyCheckpoint(checkpoint, sampleAudit);
    el("anchor-output").innerHTML =
      '<p class="tamper-verdict verdict-prepared"><strong>PREPARED, NOT ANCHORED.</strong> ' +
      "Checkpoint and anchor payload built in this tab. Nothing was published to a " +
      "transparency log, chain or timestamp service.</p>" +
      '<p class="judge-result">Tree size ' + checkpoint.treeSize +
      ' audit entries. Merkle root <span class="mono hash-wrap">' +
      esc(checkpoint.merkleRoot) + '</span>. Audit head <span class="mono hash-wrap">' +
      esc(checkpoint.auditHead) + '</span>. Sheet fingerprint <span class="mono hash-wrap">' +
      esc(checkpoint.sheetFingerprint) + "</span>.</p>" +
      '<pre class="peer-log" aria-label="Checkpoint text">' +
      esc(checkpoint.checkpointText) + "</pre>" +
      '<p class="trace-note">Checkpoint hash <span class="mono hash-wrap">' +
      esc(checkpoint.checkpointHash) + '</span>. Anchor payload hash <span class="mono hash-wrap">' +
      esc(checkpoint.anchorPayload.payloadHash) + "</span>. Intended targets, not contacted: " +
      esc(checkpoint.anchorPayload.intendedTargets.join(", ")) + ".</p>" +
      checkList(verified.checks) +
      '<p class="trace-note">' + esc(checkpoint.note) + "</p>";
    return checkpoint;
  }
  function verifyAnchorProof() {
    if (!state.checkpoint) renderAnchor();
    var index = Number(el("anchor-proof-index").value);
    var proof = core.inclusionProof(sampleAudit, index);
    var verified = core.verifyInclusionProof(
      sampleAudit[index], proof, state.checkpoint.merkleRoot);
    el("anchor-output").insertAdjacentHTML("beforeend",
      '<div class="anchor-proof"><p class="judge-result"><strong>Inclusion proof ' +
      (verified.ok ? "verified locally." : "FAILED locally.") + "</strong> Audit entry " +
      (index + 1) + " of " + proof.treeSize + ', leaf <span class="mono hash-wrap">' +
      esc(proof.leafHash) + '</span>, ' + proof.steps.length +
      " proof steps, computed root <span class=\"mono hash-wrap\">" +
      esc(verified.computedRoot) + "</span>.</p>" + checkList(verified.checks) +
      '<p class="trace-note">Local verification only. The root itself is prepared, ' +
      "not anchored, so this does not prove the entry existed at any time to a third party.</p></div>");
    return verified;
  }

  el("prepare-payment").addEventListener("click", preparePayment);
  el("payment-rail").addEventListener("change", preparePayment);
  el("download-bundle").addEventListener("click", function () {
    downloadJson("fairtable-verification-bundle.json", state.bundle);
  });
  el("sign-sample-bundle").addEventListener("click", signSample);
  el("fetch-public-key").addEventListener("click", fetchPublicKey);
  el("verify-bundle-paste").addEventListener("click", verifyPasted);
  el("copy-verifier-command").addEventListener("click", function () {
    copyText("node verifier/verify.mjs fairtable-verification-bundle.json" +
      (state.publicKey
        ? " --pin " + state.publicKey.publicKeyFingerprint : ""), function () {
      el("verifier-command").textContent =
        "Copied. Run it offline against the downloaded bundle.";
    });
  });
  el("copy-memo").addEventListener("click", function () {
    if (!state.attestation) return;
    copyText(state.attestation.memo, function () {
      el("payment-transfer-id").select();
    });
  });
  el("copy-pin").addEventListener("click", function () {
    if (!state.publicKey) {
      publicKeyUnavailable("Fetch the public key first, then copy its fingerprint.");
      return;
    }
    copyText(state.publicKey.publicKeyFingerprint, function () {
      el("public-key-output").insertAdjacentHTML("beforeend",
        '<p class="trace-note">Fingerprint copied. Pin it through a channel you already trust, not only this page.</p>');
    });
  });
  el("run-fuzz").addEventListener("click", runFuzzLive);
  el("export-fuzz").addEventListener("click", function () {
    if (state.fuzzReport) {
      downloadJson("fairtable-fuzz-report.json", state.fuzzReport);
    }
  });

  ["tamper-audit", "tamper-manifest", "tamper-deal"].forEach(function (id) {
    el(id).addEventListener("change", renderTamper);
  });
  el("prepare-anchor").addEventListener("click", function () {
    renderAnchor(); verifyAnchorProof();
  });
  el("verify-anchor-proof").addEventListener("click", verifyAnchorProof);
  el("download-anchor").addEventListener("click", function () {
    if (!state.checkpoint) renderAnchor();
    downloadJson("fairtable-anchor-payload-prepared.json",
      state.checkpoint.anchorPayload);
  });
  sampleAudit.forEach(function (entry, index) {
    var option = document.createElement("option");
    option.value = index;
    option.textContent = "Entry " + entry.seq + ", " + entry.type;
    if (index === sampleAudit.length - 1) option.selected = true;
    el("anchor-proof-index").appendChild(option);
  });
  renderTamper();
  renderAnchor();
  verifyAnchorProof();
  preparePayment();
  loadCommittedFuzz();

  /* Deep links: verify.html#verifier, #public-key, #payment, #tamper, #anchor,
     #payment-ft_... and #fuzz highlight the named section. */
  var paymentLink = core.parsePaymentDeepLink(window.location.href);
  var targetId = paymentLink ? "payment"
    : window.location.hash.replace("#", "");
  if (["verifier", "public-key", "payment", "fuzz", "tamper", "anchor"].indexOf(targetId) !== -1) {
    var target = el(targetId);
    if (target) {
      target.classList.add("trace-target");
      target.classList.add("is-revealed");
      setTimeout(function () {
        target.scrollIntoView({ behavior: "instant", block: "start" });
      }, 60);
    }
  }
})();
