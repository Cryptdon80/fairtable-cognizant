/*
 * FairTable local conformance auditor and peer consent flow.
 *
 * Honest scope: these are local checks on the public artifacts shipped with
 * this prototype. They are not the official Open Agentic Web conformance
 * checker and a local pass is not an official conformance claim.
 *
 * Peer rule: the creator peer network file is only fetched as a peer call
 * after the visitor approves the consent dialog. Declining, closing the
 * dialog or doing nothing makes no peer call. Fail closed.
 *
 * Key rule: bring your own key is optional and session only. A key typed
 * here is kept in session storage for this tab, is never written into a
 * public artifact and is not sent anywhere, because the LLM router is a
 * placeholder with no provider endpoint wired yet. The sample deal needs
 * no key and no sign in.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) {
    module.exports = api;
  }
  root.FairTableConformance = api;
  if (typeof document !== "undefined") {
    api.initBrowser();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var PRIVATE_KEYS = [
    "buyerMax", "sellerMin", "privateMax", "privateMin",
    "maxBudget", "minPrice", "privateLimit", "privateMandate"
  ];
  var SECRET_PATTERN = /\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|AKIA[0-9A-Z]{12,})\b/;

  function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
  }

  function findPrivateKeys(value, path, found) {
    if (Array.isArray(value)) {
      value.forEach(function (item, index) {
        findPrivateKeys(item, path + "[" + index + "]", found);
      });
      return found;
    }
    if (isObject(value)) {
      Object.keys(value).forEach(function (key) {
        if (PRIVATE_KEYS.indexOf(key) !== -1) found.push(path + "." + key);
        findPrivateKeys(value[key], path + "." + key, found);
      });
    }
    return found;
  }

  function hasSecretLikeValue(value) {
    return SECRET_PATTERN.test(JSON.stringify(value || {}));
  }

  function canCallPeer(consentState) {
    return consentState === "approved";
  }

  function check(id, label, status, detail) {
    return { id: id, label: label, status: status, detail: detail };
  }

  function peerPolicyOk(policy) {
    return isObject(policy) &&
      policy.default === "deny" &&
      policy.consent_required_before_peer_call === true &&
      policy.fail_closed === true &&
      Array.isArray(policy.deny) &&
      policy.deny.indexOf("private mandates") !== -1;
  }

  function byokOk(router) {
    return isObject(router) &&
      router.mode === "byok" &&
      router.key_storage === "session-only" &&
      (router.api_key === null || router.api_key === undefined) &&
      router.key_required === false;
  }

  /*
   * Pure evaluation so Node tests can run the same checks as the panel.
   * input: { manifest, network, links, wellKnown, creator, errors }
   * creator stays null until peer consent is approved.
   * peerState: "not-asked" | "approved" | "declined"
   */
  function evaluateArtifacts(input, peerState) {
    input = input || {};
    var errors = input.errors || {};
    var manifest = input.manifest;
    var network = input.network;
    var links = input.links;
    var wellKnown = input.wellKnown;
    var creator = input.creator;
    var checks = [];

    var manifestAgents = isObject(manifest) && Array.isArray(manifest.agents)
      ? manifest.agents.map(function (a) { return a.id; }) : [];
    checks.push(check(
      "manifest",
      "agent-manifest.json parses and names front_man",
      !errors.manifest && isObject(manifest) && manifest.name === "FairTable" &&
        manifest.entry_agent === "front_man" && manifestAgents.indexOf("front_man") !== -1
        ? "pass" : "fail",
      errors.manifest || (isObject(manifest)
        ? "FairTable " + (manifest.version || "") + ", entry agent " + (manifest.entry_agent || "missing") + "."
        : "Manifest could not be read.")
    ));

    var actionIds = isObject(manifest) && Array.isArray(manifest.actions)
      ? manifest.actions.map(function (a) { return a.id; }) : [];
    var unresolved = [];
    if (isObject(network)) {
      var nodeIds = []
        .concat((network.agents || []).map(function (a) { return a.id; }))
        .concat((network.tools || []).map(function (t) { return t.id; }))
        .concat((network.peers || []).map(function (p) { return p.id; }));
      (network.agents || []).forEach(function (agent) {
        (agent.actions || []).forEach(function (action) {
          if (actionIds.indexOf(action) === -1) unresolved.push(agent.id + " action " + action);
        });
      });
      (network.edges || []).forEach(function (edge) {
        if (nodeIds.indexOf(edge.from) === -1) unresolved.push("edge from " + edge.from);
        if (nodeIds.indexOf(edge.to) === -1) unresolved.push("edge to " + edge.to);
      });
    }
    checks.push(check(
      "network",
      "fairtable.network.json is a resolved data only agent graph",
      !errors.network && isObject(network) && network.resolved === true &&
        network.data_only === true && network.entry_agent === "front_man" &&
        unresolved.length === 0 ? "pass" : "fail",
      errors.network || (unresolved.length
        ? "Unresolved references: " + unresolved.join(", ") + "."
        : (network && network.agents ? network.agents.length : 0) +
          " agents inline, every edge and action reference resolves.")
    ));

    var rels = isObject(links) && Array.isArray(links.links)
      ? links.links.map(function (l) { return l.rel; }) : [];
    var requiredRels = ["agent-manifest", "agent-network", "creator-peer-network", "well-known-agent-manifest", "conformance"];
    var missingRels = requiredRels.filter(function (rel) { return rels.indexOf(rel) === -1; });
    checks.push(check(
      "links",
      "links.json lists the public artifacts",
      !errors.links && missingRels.length === 0 ? "pass" : "fail",
      errors.links || (missingRels.length
        ? "Missing link relations: " + missingRels.join(", ") + "."
        : rels.length + " links listed, including manifest, network, creator peer and conformance.")
    ));

    checks.push(check(
      "well-known",
      ".well-known/agent-manifest.json matches the manifest",
      !errors.wellKnown && isObject(wellKnown) && isObject(manifest) &&
        wellKnown.name === manifest.name && wellKnown.version === manifest.version &&
        wellKnown.entry_agent === "front_man" ? "pass" : "fail",
      errors.wellKnown || "Well known copy carries the same name, version and front_man entry agent."
    ));

    checks.push(check(
      "peer-policy",
      "Peer policy denies private mandates and fails closed",
      isObject(manifest) && peerPolicyOk(manifest.peer_policy) &&
        isObject(network) && peerPolicyOk(network.peer_policy) ? "pass" : "fail",
      "Default deny. Consent is required before any peer call. Private mandates are on the deny list."
    ));

    var publicArtifacts = [manifest, network, links, wellKnown, creator].filter(Boolean);
    var privateFound = [];
    publicArtifacts.forEach(function (artifact) {
      findPrivateKeys(artifact, "$", privateFound);
    });
    var secretFound = publicArtifacts.some(hasSecretLikeValue);
    checks.push(check(
      "no-private-values",
      "No private mandate keys or secret like values in public artifacts",
      privateFound.length === 0 && !secretFound ? "pass" : "fail",
      privateFound.length
        ? "Private keys found at " + privateFound.join(", ") + "."
        : secretFound
          ? "A secret like value was found in a public artifact."
          : "Public files carry public terms and policy only."
    ));

    checks.push(check(
      "byok",
      "LLM router is BYOK, session only, with no key in artifacts",
      isObject(manifest) && byokOk(manifest.llm_router) ? "pass" : "fail",
      isObject(manifest) && isObject(manifest.llm_router)
        ? "Router status: " + manifest.llm_router.status + ". Key storage: " +
          manifest.llm_router.key_storage + ". No provider endpoint is wired yet."
        : "No llm_router block found."
    ));

    checks.push(check(
      "zero-key",
      "Zero key judge mode needs no key and no sign in",
      isObject(manifest) && isObject(manifest.zero_key_judge_mode) &&
        manifest.zero_key_judge_mode.enabled === true &&
        manifest.zero_key_judge_mode.requires_api_key === false &&
        manifest.zero_key_judge_mode.requires_sign_in === false ? "pass" : "fail",
      "The disclosed sample deal runs deterministic code. Try it with no key."
    ));

    if (!canCallPeer(peerState) || !creator) {
      checks.push(check(
        "creator-peer",
        "Creator peer network checked only after consent",
        "warn",
        peerState === "declined"
          ? "Consent declined. No peer call was made. That is the fail closed path working."
          : "Not called yet. Approve the peer consent dialog to read the sample creator public offer."
      ));
    } else {
      var creatorPrivate = findPrivateKeys(creator, "$", []);
      checks.push(check(
        "creator-peer",
        "Creator peer network checked only after consent",
        !errors.creator && creator.resolved === true && creator.data_only === true &&
          isObject(creator.public_offer) && peerPolicyOk(creator.peer_policy) &&
          creatorPrivate.length === 0 ? "pass" : "fail",
        errors.creator || "Sample creator public offer read after consent. No private minimum is in the peer file."
      ));
    }

    checks.push(check(
      "official",
      "Official Open Agentic Web checker",
      "warn",
      "Not verified. Stage 1 still needs the official runtime and chat surface, real BYOK model request, action bridge, creator peer on its own origin, then check_site.mjs on the live URL. Local checks are not official conformance."
    ));

    return checks;
  }

  function summarize(checks) {
    var summary = { pass: 0, warn: 0, fail: 0, total: checks.length };
    checks.forEach(function (item) { summary[item.status] += 1; });
    return summary;
  }

  function initBrowser() {
    function el(id) { return document.getElementById(id); }
    var list = el("conformance-list");
    if (!list) return;
    var summaryEl = el("conformance-summary");
    var peerStatus = el("peer-status");
    var peerResult = el("peer-result");
    var dialog = el("peer-consent-dialog");
    var peerState = "not-asked";
    var creatorCache = null;
    var lastInput = null;

    function esc(value) {
      return String(value).replace(/[&<>"']/g, function (c) {
        return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
      });
    }

    function iconFor(status) {
      if (status === "pass") return "icon-check";
      if (status === "fail") return "icon-cross";
      return "icon-alert";
    }

    function render(checks) {
      var summary = summarize(checks);
      list.innerHTML = checks.map(function (item) {
        return "<li><span class=\"status-icon status-" +
          (item.status === "pass" ? "ok" : item.status === "fail" ? "bad" : "warn") +
          "\" aria-hidden=\"true\"><svg><use href=\"#" + iconFor(item.status) + "\"></use></svg></span>" +
          "<div><strong>" + esc(item.label) + "</strong> " +
          "<em class=\"tag " + (item.status === "pass" ? "tag-ok" : item.status === "fail" ? "tag-bad" : "tag-wait") + "\">" +
          esc(item.status.toUpperCase()) + "</em><small>" + esc(item.detail) + "</small></div></li>";
      }).join("");
      if (summaryEl) {
        summaryEl.textContent = summary.pass + " pass, " + summary.warn + " waiting or not verified, " +
          summary.fail + " fail, out of " + summary.total + " local checks. " +
          "Local checks only. Not verified against the official checker.";
      }
    }

    function fetchJson(path) {
      return fetch(path, { cache: "no-store" }).then(function (response) {
        if (!response.ok) throw new Error(path + " returned " + response.status + ".");
        return response.json();
      });
    }

    function settle(promise) {
      return promise.then(
        function (value) { return { value: value, error: null }; },
        function (error) { return { value: null, error: String(error && error.message || error) }; }
      );
    }

    function runChecks() {
      if (summaryEl) summaryEl.textContent = "Running local checks on the public artifacts.";
      return Promise.all([
        settle(fetchJson("agent-manifest.json")),
        settle(fetchJson("fairtable.network.json")),
        settle(fetchJson("links.json")),
        settle(fetchJson(".well-known/agent-manifest.json"))
      ]).then(function (results) {
        lastInput = {
          manifest: results[0].value,
          network: results[1].value,
          links: results[2].value,
          wellKnown: results[3].value,
          creator: creatorCache,
          errors: {
            manifest: results[0].error,
            network: results[1].error,
            links: results[2].error,
            wellKnown: results[3].error
          }
        };
        render(evaluateArtifacts(lastInput, peerState));
      });
    }

    function rerender() {
      if (lastInput) {
        lastInput.creator = creatorCache;
        render(evaluateArtifacts(lastInput, peerState));
      } else {
        runChecks();
      }
    }

    function setPeerStatus(text) {
      if (peerStatus) peerStatus.textContent = text;
    }

    function declinePeer() {
      peerState = "declined";
      setPeerStatus("Consent declined. No peer call was made. The sample deal still works with no key.");
      if (peerResult) peerResult.hidden = true;
      rerender();
    }

    function approvePeer() {
      peerState = "approved";
      setPeerStatus("Consent approved. Reading the sample creator public offer now.");
      settle(fetchJson("creator.network.json")).then(function (result) {
        if (result.error) {
          if (lastInput) lastInput.errors.creator = result.error;
          setPeerStatus("Peer read failed: " + result.error + " No private data was requested.");
          rerender();
          return;
        }
        creatorCache = result.value;
        var offer = creatorCache.public_offer || {};
        setPeerStatus("Creator peer read after consent. Public terms only. No private minimum was requested or received.");
        if (peerResult) {
          peerResult.hidden = false;
          peerResult.innerHTML =
            "<strong>" + esc(offer.creator_name || "Sample creator") + "</strong>" +
            "<span>" + esc(offer.deliverable_count || "") + " clips, " + esc(offer.format || "") +
            ", captions " + (offer.captions ? "included" : "not stated") +
            ", delivery " + esc(offer.delivery_days || "") + " days, " +
            esc(offer.revisions || "") + " revision round, " + esc(offer.usage_days || "") +
            " days " + esc(String(offer.usage_type || "").toLowerCase()) + " usage.</span>" +
            "<small>Sample creator peer is a local file for judge mode. In production it lives on the creator own origin.</small>";
        }
        rerender();
      });
    }

    var runButton = el("run-conformance");
    if (runButton) runButton.addEventListener("click", runChecks);

    var connectButton = el("connect-creator-peer");
    if (connectButton && dialog && typeof dialog.showModal === "function") {
      connectButton.addEventListener("click", function () { dialog.showModal(); });
    } else if (connectButton) {
      connectButton.addEventListener("click", function () {
        setPeerStatus("Consent dialog is not supported in this browser, so no peer call was made.");
      });
    }

    var approveButton = el("peer-consent-approve");
    var declineButton = el("peer-consent-decline");
    var closeButton = el("peer-consent-close");
    if (approveButton) approveButton.addEventListener("click", function () {
      dialog.close();
      approvePeer();
    });
    if (declineButton) declineButton.addEventListener("click", function () {
      dialog.close();
      declinePeer();
    });
    if (closeButton) closeButton.addEventListener("click", function () { dialog.close(); });
    if (dialog) {
      dialog.addEventListener("close", function () {
        if (peerState === "not-asked") declinePeer();
      });
      dialog.addEventListener("click", function (event) {
        if (event.target === dialog) dialog.close();
      });
    }

    var sampleButton = el("conformance-sample");
    if (sampleButton) sampleButton.addEventListener("click", function () {
      var preset = el("preset-deal");
      if (preset) preset.click();
    });

    /* BYOK, session only. The key value is never rendered or logged. */
    var keyInput = el("byok-key");
    var keyStatus = el("byok-status");
    var saveKey = el("byok-save");
    var clearKey = el("byok-clear");
    function paintKeyStatus() {
      if (!keyStatus) return;
      var saved = false;
      try { saved = Boolean(sessionStorage.getItem("fairtable-byok-key")); } catch (e) { saved = false; }
      keyStatus.textContent = saved
        ? "A key is saved for this session only. It is not sent anywhere by this prototype."
        : "No key saved. The sample deal needs no key.";
    }
    if (saveKey && keyInput) saveKey.addEventListener("click", function () {
      var value = keyInput.value.trim();
      if (!value) {
        if (keyStatus) keyStatus.textContent = "Paste a key first, or just run the zero key sample deal.";
        return;
      }
      try { sessionStorage.setItem("fairtable-byok-key", value); } catch (e) { /* session storage unavailable */ }
      keyInput.value = "";
      paintKeyStatus();
    });
    if (clearKey) clearKey.addEventListener("click", function () {
      try { sessionStorage.removeItem("fairtable-byok-key"); } catch (e) { /* ignore */ }
      if (keyInput) keyInput.value = "";
      paintKeyStatus();
    });
    paintKeyStatus();

    runChecks();
  }

  return {
    evaluateArtifacts: evaluateArtifacts,
    summarize: summarize,
    canCallPeer: canCallPeer,
    findPrivateKeys: findPrivateKeys,
    hasSecretLikeValue: hasSecretLikeValue,
    initBrowser: initBrowser
  };
});
