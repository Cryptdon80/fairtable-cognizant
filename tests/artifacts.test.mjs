import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const conformance = require("../conformance.js");

function readJson(path) {
  return JSON.parse(readFileSync(new URL("../" + path, import.meta.url), "utf8"));
}

const manifest = readJson("agent-manifest.json");
const network = readJson("fairtable.network.json");
const creator = readJson("creator.network.json");
const links = readJson("links.json");
const wellKnown = readJson(".well-known/agent-manifest.json");
const indexHtml = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const conformanceJs = readFileSync(new URL("../conformance.js", import.meta.url), "utf8");

test("artifacts: manifest names front_man and publishes every artifact", () => {
  assert.equal(manifest.name, "FairTable");
  assert.equal(manifest.entry_agent, "front_man");
  assert.ok(manifest.agents.some((agent) => agent.id === "front_man"));
  assert.equal(manifest.artifacts.network, "fairtable.network.json");
  assert.equal(manifest.artifacts.creator_peer_network, "creator.network.json");
  assert.equal(manifest.artifacts.links, "links.json");
  assert.equal(manifest.artifacts.well_known_manifest, ".well-known/agent-manifest.json");
  assert.equal(manifest.conformance.official_checker_verified, false);
});

test("artifacts: brand network is a resolved data only graph that resolves", () => {
  assert.equal(network.resolved, true);
  assert.equal(network.data_only, true);
  assert.equal(network.entry_agent, "front_man");
  const actionIds = new Set(manifest.actions.map((action) => action.id));
  const nodeIds = new Set([
    ...network.agents.map((agent) => agent.id),
    ...network.tools.map((tool) => tool.id),
    ...network.peers.map((peer) => peer.id)
  ]);
  for (const agent of network.agents) {
    assert.equal(agent.may_receive_private_mandates, false, agent.id);
    for (const action of agent.actions) assert.ok(actionIds.has(action), agent.id + " " + action);
  }
  for (const edge of network.edges) {
    assert.ok(nodeIds.has(edge.from), "edge from " + edge.from);
    assert.ok(nodeIds.has(edge.to), "edge to " + edge.to);
  }
  const peerEdge = network.edges.find((edge) => edge.type === "peer_call");
  assert.equal(peerEdge.consent_required, true);
  assert.equal(peerEdge.fail_closed, true);
});

test("artifacts: creator peer is resolved, public only, and policy denies mandates", () => {
  assert.equal(creator.resolved, true);
  assert.equal(creator.data_only, true);
  assert.equal(creator.public_offer.deliverable_count, 5);
  assert.equal(creator.public_offer.exclusivity_days, 14);
  assert.equal(creator.public_offer.evidence[0].label, "linked");
  assert.equal(creator.public_offer.evidence[0].source_type, "sample");
  for (const policy of [manifest.peer_policy, network.peer_policy, creator.peer_policy]) {
    assert.equal(policy.default, "deny");
    assert.equal(policy.consent_required_before_peer_call, true);
    assert.equal(policy.fail_closed, true);
    assert.ok(policy.deny.includes("private mandates"));
  }
});

test("artifacts: links and well known manifest line up with the manifest", () => {
  const rels = links.links.map((link) => link.rel);
  for (const rel of ["agent-manifest", "agent-network", "creator-peer-network", "well-known-agent-manifest", "conformance"]) {
    assert.ok(rels.includes(rel), rel);
  }
  assert.deepEqual(wellKnown, manifest);
});

test("artifacts: no private mandate keys or secret like values in public files", () => {
  for (const artifact of [manifest, network, creator, links, wellKnown]) {
    assert.deepEqual(conformance.findPrivateKeys(artifact, "$", []), []);
    assert.equal(conformance.hasSecretLikeValue(artifact), false);
  }
});

test("artifacts: BYOK is a session only placeholder and zero key mode is on", () => {
  assert.equal(manifest.llm_router.mode, "byok");
  assert.equal(manifest.llm_router.key_storage, "session-only");
  assert.equal(manifest.llm_router.api_key, null);
  assert.equal(manifest.llm_router.endpoint, null);
  assert.equal(manifest.zero_key_judge_mode.enabled, true);
  assert.equal(manifest.zero_key_judge_mode.requires_api_key, false);
  assert.equal(manifest.zero_key_judge_mode.requires_sign_in, false);
  assert.ok(conformanceJs.includes("sessionStorage.setItem"));
  assert.ok(!conformanceJs.includes("localStorage.setItem"));
});

test("conformance: local checks pass, peer waits for consent, official stays unverified", () => {
  const input = { manifest, network, links, wellKnown, creator: null, errors: {} };
  const before = conformance.evaluateArtifacts(input, "not-asked");
  const byId = Object.fromEntries(before.map((item) => [item.id, item.status]));
  assert.equal(byId.manifest, "pass");
  assert.equal(byId.network, "pass");
  assert.equal(byId.links, "pass");
  assert.equal(byId["well-known"], "pass");
  assert.equal(byId["peer-policy"], "pass");
  assert.equal(byId.byok, "pass");
  assert.equal(byId["zero-key"], "pass");
  assert.equal(byId["creator-peer"], "warn");
  assert.equal(byId.official, "warn");
  assert.equal(conformance.summarize(before).fail, 0);

  const declined = conformance.evaluateArtifacts(input, "declined");
  assert.equal(declined.find((item) => item.id === "creator-peer").status, "warn");
  assert.equal(conformance.canCallPeer("declined"), false);
  assert.equal(conformance.canCallPeer("not-asked"), false);

  const approved = conformance.evaluateArtifacts({ ...input, creator }, "approved");
  assert.equal(approved.find((item) => item.id === "creator-peer").status, "pass");
  assert.equal(conformance.canCallPeer("approved"), true);
});

test("conformance: broken artifacts fail honestly instead of passing", () => {
  const broken = conformance.evaluateArtifacts(
    { manifest: null, network: null, links: null, wellKnown: null, creator: null, errors: { manifest: "missing" } },
    "not-asked"
  );
  assert.ok(conformance.summarize(broken).fail >= 4);
});

test("ui: conformance panel, peer consent dialog and sample ids are present", () => {
  for (const id of [
    "preset-deal", "preset-no-deal", "preset-missing", "run-negotiation",
    "conformance", "run-conformance", "conformance-list", "conformance-summary",
    "connect-creator-peer", "peer-consent-dialog", "peer-consent-approve",
    "peer-consent-decline", "byok-key", "byok-save", "byok-clear",
    "trust", "consent-revoke", "consent-restore", "counterfactual-list",
    "freshness-list", "trust-check-list", "path-panel", "approve-brand", "approve-creator",
    "reject-brand", "reject-creator", "buyer-mandate-status",
    "seller-mandate-status", "brief-exclusivity", "offer-cancellation",
    "menu-button", "theme-button"
  ]) {
    assert.ok(indexHtml.includes('id="' + id + '"'), id);
  }
  assert.ok(indexHtml.includes("Not verified against the official checker"));
  assert.ok(!indexHtml.includes('id="research"'), "no research section on the website");
  assert.ok(!indexHtml.includes("Research questions"), "research stays internal, not on the website");
  assert.ok(indexHtml.includes("FairTable Trust Protocol"));
  assert.ok(indexHtml.includes("One approval is not a deal"));
  assert.ok(!indexHtml.includes("\u2014"), "no em dash in the page");
});
