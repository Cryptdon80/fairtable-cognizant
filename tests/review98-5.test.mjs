import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const core = require("../core.js");

function read(path) {
  return readFileSync(new URL("../" + path, import.meta.url), "utf8");
}
function approvedSample() {
  const sample = core.judgeSample("deal");
  const sheet = core.decideDealSheet(
    core.decideDealSheet(sample.sheet, "approved", "brand").sheet,
    "approved", "creator").sheet;
  const audit = core.appendAudit(sample.audit, {
    at: "2026-12-23T00:00:00.000Z", type: "approval",
    summary: "Sample brand and creator approved " + sheet.fingerprint + "." });
  const manifest = core.buildAuditManifest({ sheet, audit,
    commitments: sample.commitments, issuedAt: "2026-12-23T00:00:00.000Z" });
  return { sample, sheet, audit, manifest };
}

test("tamper toggle: off passes, each toggle on fails only its row, off again passes", () => {
  const { sheet, audit, manifest } = approvedSample();
  const input = { sheet, audit, manifest };
  const clean = core.tamperDemoState(input, {});
  assert.equal(clean.status, "PASS");
  assert.ok(clean.rows.every((row) => row.ok && row.expectedHash === row.actualHash));
  for (const key of ["audit", "manifest", "deal"]) {
    const tampered = core.tamperDemoState(input, { [key]: true });
    assert.equal(tampered.status, "FAIL", key);
    for (const row of tampered.rows) {
      if (row.key === key) {
        assert.equal(row.status, "FAIL", key);
        assert.notEqual(row.expectedHash, row.actualHash, key + " hash mismatch shown");
        assert.ok(row.changedField, key + " names the edited field");
      } else {
        assert.equal(row.status, "PASS", key + " leaves " + row.key + " passing");
      }
    }
    assert.equal(core.tamperDemoState(input, {}).status, "PASS", key + " off passes");
  }
  const all = core.tamperDemoState(input, { audit: true, manifest: true, deal: true });
  assert.ok(all.rows.every((row) => row.status === "FAIL"));
  assert.match(all.limits, /trusted copy/);
  assert.match(all.limits, /No anchor is published/);
});

test("tamper toggle: originals are never edited", () => {
  const { sheet, audit, manifest } = approvedSample();
  const before = JSON.stringify({ sheet, audit, manifest });
  core.tamperDemoState({ sheet, audit, manifest },
    { audit: true, manifest: true, deal: true });
  assert.equal(JSON.stringify({ sheet, audit, manifest }), before);
  assert.ok(core.verifyAuditDetailed(audit).ok);
  assert.ok(core.verifyDealSheet(sheet));
  assert.ok(core.verifyAuditManifest(manifest, {}).ok);
});

test("csv brief import: quoted commas, CRLF, aliases and mapping to brief fields", () => {
  const csv = "title,clips,deliverable,format,captions,deadline,revisions,usageDays,usage\r\n" +
    '"Launch, phase one",4,"clips with ""hook"" text",vertical,yes,2,1,30,paid\r\n';
  const result = core.parseCsvBrief(csv);
  assert.equal(result.ok, true, JSON.stringify(result.errors));
  assert.equal(result.briefs[0].title, "Launch, phase one");
  assert.equal(result.briefs[0].deliverable, 'clips with "hook" text');
  assert.equal(result.briefs[0].deliverableCount, 4);
  assert.equal(result.briefs[0].format, "Vertical 9:16");
  assert.equal(result.briefs[0].captions, true);
  assert.equal(result.briefs[0].usageType, "Paid social");
  assert.equal(core.validateBrief(result.briefs[0]).ok, true);
  assert.equal(core.parseBriefImport(csv, "auto").format, "csv");
});

test("csv brief import: errors per row and field, valid rows still usable", () => {
  const csv = [
    "title,deliverableCount,deliverable,format,deadlineDays,revisions,usageDays,usageType,notes",
    "Good brief,5,clips,Vertical 9:16,3,1,30,Paid social,hello",
    "Bad count,five,clips,Vertical 9:16,3,1,30,Paid social,x",
    "Bad format,5,clips,Triangle,0,-1,30,Everywhere,x",
    "Short row,5,clips"
  ].join("\n");
  const result = core.parseCsvBrief(csv);
  assert.equal(result.usable, true);
  assert.equal(result.briefs.length, 1);
  assert.equal(result.rows[0].ok, true);
  assert.equal(result.rows[0].warnings[0].field, "notes");
  assert.ok(result.rows[1].errors.some((e) => e.row === 3 && e.field === "deliverableCount"));
  assert.ok(result.rows[2].errors.some((e) => e.row === 4 && e.field === "format"));
  assert.ok(result.rows[2].errors.some((e) => e.row === 4 && e.field === "deadlineDays"));
  assert.ok(result.rows[2].errors.some((e) => e.row === 4 && e.field === "usageType"));
  assert.ok(result.rows[3].errors.some((e) => e.row === 5 && /cells/.test(e.message)));
});

test("brief import: private limits rejected, value never kept or echoed", () => {
  const secret = "987654321";
  const csv = "title,deliverableCount,deliverable,format,deadlineDays,revisions,usageDays,usageType,buyerMax\n" +
    "Brief,5,clips,Vertical 9:16,3,1,30,Paid social," + secret;
  const fromCsv = core.parseCsvBrief(csv);
  assert.equal(fromCsv.usable, false);
  assert.ok(!JSON.stringify(fromCsv).includes(secret));
  assert.match(fromCsv.errors[0].message, /never in a shared brief file/);
  const fromJson = core.parseJsonBrief(JSON.stringify({ briefs: [{
    title: "Brief", deliverableCount: 5, deliverable: "clips",
    format: "Vertical 9:16", deadlineDays: 3, revisions: 1, usageDays: 30,
    usageType: "Paid social", maxBudget: Number(secret) }] }));
  assert.equal(fromJson.usable, false);
  assert.ok(!JSON.stringify(fromJson).includes(secret));
  assert.ok(!JSON.stringify(fromJson).includes("maxBudget\"") ||
    fromJson.errors[0].field === "maxBudget");
});

test("json brief import: object, brief wrapper and list forms, per row errors", () => {
  const one = { title: "One", deliverableCount: 2, deliverable: "photos",
    format: "square", deadlineDays: 4, revisions: 0, usageDays: 14,
    usageType: "organic" };
  assert.equal(core.parseJsonBrief(JSON.stringify(one)).briefs[0].format, "Square 1:1");
  assert.equal(core.parseJsonBrief(JSON.stringify({ brief: one })).usable, true);
  const list = core.parseBriefImport(JSON.stringify([one,
    { ...one, title: "", deliverableCount: 1.5 }, "not a brief"]), "auto");
  assert.equal(list.format, "json");
  assert.equal(list.briefs.length, 1);
  assert.ok(list.rows[1].errors.some((e) => e.row === 2 && e.field === "title"));
  assert.ok(list.rows[1].errors.some((e) => e.row === 2 && e.field === "deliverableCount"));
  assert.ok(list.rows[2].errors.some((e) => e.row === 3));
  assert.equal(core.parseJsonBrief("{nope").usable, false);
  assert.equal(core.parseBriefImport("", "auto").usable, false);
  assert.equal(core.parseCsvBrief("x".repeat(262145)).usable, false);
});

test("sample brief files match the core samples and carry no private limit", () => {
  assert.equal(read("samples/brief-sample.csv"), core.SAMPLE_BRIEF_CSV);
  assert.equal(read("samples/brief-sample.json"), core.SAMPLE_BRIEF_JSON);
  for (const sample of [core.SAMPLE_BRIEF_CSV, core.SAMPLE_BRIEF_JSON]) {
    assert.ok(!/buyerMax|sellerMin|maxBudget|minPrice|privateLimit|budget/i.test(sample));
    const parsed = core.parseBriefImport(sample, "auto");
    assert.equal(parsed.ok, true, JSON.stringify(parsed.errors));
    assert.equal(parsed.briefs.length, 2);
  }
});

test("merkle inclusion proofs verify for every leaf, odd and even trees", () => {
  for (const size of [1, 2, 3, 5, 6, 7, 8]) {
    let audit = [];
    for (let i = 0; i < size; i += 1) {
      audit = core.appendAudit(audit, { at: "2026-12-23T00:00:00.000Z",
        type: "event", summary: "Entry " + (i + 1) + " of " + size + "." });
    }
    const root = core.merkleRoot(audit.map(core.merkleLeafHash));
    for (let i = 0; i < size; i += 1) {
      const proof = core.inclusionProof(audit, i);
      assert.equal(proof.merkleRoot, root);
      assert.equal(core.verifyInclusionProof(audit[i], proof, root).ok, true,
        "size " + size + " leaf " + i);
      const edited = { ...audit[i], summary: audit[i].summary + " edited" };
      assert.equal(core.verifyInclusionProof(edited, proof, root).ok, false);
    }
    assert.equal(core.inclusionProof(audit, size), null);
  }
});

test("transparency checkpoint: prepared only, payload unpublished, anchored claim refused", () => {
  const { sheet, audit } = approvedSample();
  const checkpoint = core.buildTransparencyCheckpoint(
    { audit, sheet, issuedAt: "2026-12-23T00:00:00.000Z" });
  assert.equal(checkpoint.status, "prepared-not-anchored");
  assert.equal(checkpoint.published, false);
  assert.equal(checkpoint.anchored, false);
  assert.equal(checkpoint.anchorPayload.status, "prepared-not-anchored");
  assert.equal(checkpoint.anchorPayload.published, false);
  assert.match(checkpoint.note, /not been published/);
  assert.equal(core.verifyTransparencyCheckpoint(checkpoint, audit).ok, true);
  const parsed = core.parseTransparencyCheckpoint(checkpoint.checkpointText);
  assert.equal(parsed.merkleRoot, checkpoint.merkleRoot);
  assert.equal(parsed.treeSize, audit.length);
  const claimed = JSON.parse(JSON.stringify(checkpoint));
  claimed.status = "anchored";
  claimed.anchored = true;
  claimed.published = true;
  assert.equal(core.verifyTransparencyCheckpoint(claimed, audit).ok, false);
  const editedRoot = JSON.parse(JSON.stringify(checkpoint));
  editedRoot.merkleRoot = "0".repeat(64);
  assert.equal(core.verifyTransparencyCheckpoint(editedRoot, audit).ok, false);
  const proof = core.inclusionProof(audit, audit.length - 1);
  assert.equal(core.verifyInclusionProof(
    audit[audit.length - 1], proof, checkpoint.merkleRoot).ok, true);
});

test("pages: tamper, anchor and brief import wired, menu rules preserved, no em dash", () => {
  const verify = read("verify.html");
  for (const id of ["tamper", "tamper-audit", "tamper-manifest", "tamper-deal",
    "tamper-output", "anchor", "anchor-proof-index", "prepare-anchor",
    "verify-anchor-proof", "download-anchor", "anchor-output"]) {
    assert.ok(verify.includes('id="' + id + '"'), "verify " + id);
  }
  assert.match(verify, /Prepared only\. Not anchored live\./);
  assert.match(verify, /PREPARED, NOT ANCHORED/);
  const verifyJs = read("verify.js");
  assert.match(verifyJs, /tamperDemoState/);
  assert.match(verifyJs, /buildTransparencyCheckpoint/);
  assert.match(verifyJs, /verifyInclusionProof/);
  const brief = read("brief.html");
  for (const id of ["brief-import", "brief-import-text", "brief-import-file",
    "brief-import-format", "brief-import-parse", "brief-import-sample-csv",
    "brief-import-sample-json", "brief-import-output"]) {
    assert.ok(brief.includes('id="' + id + '"'), "brief " + id);
  }
  assert.ok(brief.includes('href="samples/brief-sample.csv"'));
  assert.ok(brief.includes('href="samples/brief-sample.json"'));
  assert.ok(brief.includes('<script src="brief-import.js?v=reviewfix1224"></script>'));
  const importJs = read("brief-import.js");
  assert.match(importJs, /parseBriefImport/);
  assert.match(importJs, /brief-title/);
  assert.match(importJs, /dispatchEvent/);
  for (const page of ["index.html", "brief.html", "verify.html"]) {
    const html = read(page);
    assert.ok(html.includes('class="menu-panel"'), page + " menu panel");
    assert.ok(html.includes("menu-arrow"), page + " small menu arrows");
  }
  for (const file of ["verify.html", "verify.js", "brief.html", "brief-import.js",
    "samples/brief-sample.csv", "samples/brief-sample.json"]) {
    assert.ok(!read(file).includes("\u2014"), file + " has no em dash");
  }
});
