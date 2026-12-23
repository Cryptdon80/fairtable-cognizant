#!/usr/bin/env node
/*
 * Property based fuzz run for CI and local reproduction.
 * Runs 10,000 generated deal configs by default against the named
 * properties in core.js, writes reports/fuzz-report.json and
 * reports/fuzz.log, prints the same log, and exits 1 on any failure.
 * Generated mandate figures are sample values and are never written
 * into the report or the log. Passing is evidence about the generated
 * configs, not a proof, not official conformance and not settlement.
 *
 * Usage: node scripts/fuzz.mjs [--seed 20261224] [--configs 10000]
 */
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const core = require("../core.js");
const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function argValue(name, fallback) {
  const at = process.argv.indexOf(name);
  const value = at !== -1 ? Number(process.argv[at + 1]) : fallback;
  return Number.isInteger(value) && value > 0 ? value : fallback;
}
const seed = argValue("--seed", 20261224);
const configs = argValue("--configs", 10000);
const startedAt = new Date().toISOString();
const started = Date.now();
const report = core.runPropertyFuzz({ seed, configs });
const durationMs = Date.now() - started;
const verified = core.verifyPropertyFuzzReport(report);
const ok = report.totalFailed === 0 && verified.ok;

const lines = [
  "FairTable property fuzz",
  "started: " + startedAt,
  "node: " + process.version,
  "command: node scripts/fuzz.mjs --seed " + seed + " --configs " + configs,
  "seed: " + seed,
  "configs: " + report.configs,
  "outcomes: deal " + report.outcomes.deal +
    ", no-deal " + report.outcomes["no-deal"] +
    ", blocked " + report.outcomes.blocked +
    ", invalid " + report.outcomes.invalid,
  ...report.properties.map((row) =>
    "property " + row.key + ": " + row.passed + "/" + row.cases +
    " passed, " + row.failed + " failed. " + row.title),
  "checks: " + report.totalPassed + "/" + report.totalChecks +
    " passed, " + report.totalFailed + " failed",
  "durationMs: " + durationMs,
  "reportHash: " + report.reportHash,
  "report self hash verifies: " + verified.ok,
  ...report.failures.map((failure) =>
    "FAILURE config " + failure.index + " " + failure.property +
    ": " + failure.detail + " Reproduce with " + failure.reproduce + "."),
  "limits: " + report.limits,
  ok ? "RESULT PASS" : "RESULT FAIL"
];
const log = lines.join("\n") + "\n";
mkdirSync(join(root, "reports"), { recursive: true });
writeFileSync(join(root, "reports", "fuzz-report.json"),
  JSON.stringify({ report,
    run: { startedAt, durationMs, node: process.version,
      command: "node scripts/fuzz.mjs --seed " + seed +
        " --configs " + configs } }, null, 2) + "\n");
writeFileSync(join(root, "reports", "fuzz.log"), log);
console.log(log.trimEnd());
process.exitCode = ok ? 0 : 1;
