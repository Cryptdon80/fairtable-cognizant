import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const start = html.indexOf('id="proof-of-functionality"');
const section = html.slice(start, html.indexOf('<ol class="steps', start));

test("proof of functionality section is visible with three states in order", () => {
  assert.ok(start > -1, "section exists on the home page");
  assert.match(section, /<h2 id="proof-functionality-heading">Proof of Functionality<\/h2>/);
  const real = section.indexOf("Actually implemented and tested");
  const sample = section.indexOf("Demonstration sample or mocked");
  const notYet = section.indexOf("Not yet implemented");
  assert.ok(real > -1 && sample > real && notYet > sample, "three states in order");
  assert.equal((section.match(/class="proof-state /g) || []).length, 3);
  assert.ok(!section.includes("hidden"), "section is not hidden");
  assert.match(css, /\.proof-state-grid/);
});

test("proof section states the honest limits, server arbiter conditional", () => {
  assert.match(section, /Server arbiter, conditional: when api\/mandate and api\/negotiate are reachable/);
  assert.match(section, /labelled local fallback holds figures in memory only/);
  assert.match(section, /disclosed sample data/);
  assert.match(section, /local sample file on the same origin, not a separate live creator site/);
  assert.match(section, /No live A2A transport and no official conformance run/);
  assert.match(section, /No payment, escrow, settlement, identity verification/);
  assert.match(section, /It moves no money/);
  assert.ok(!section.includes("\u2014"), "no em dash in proof copy");
});

test("menu stays words with small arrows, unchanged count", () => {
  assert.equal((html.match(/class="menu-arrow"/g) || []).length, 15); /* plus Blind midpoint, super feature cycle */
  assert.ok(!html.includes('class="menu-num"'), "menu uses arrows, not numbers");
});

test("menu button shows X when open and hamburger when closed", () => {
  assert.match(html, /id="menu-button" aria-expanded="false"[^>]*aria-label="Open menu"/);
  assert.match(html, /class="menu-icon-open"/);
  assert.match(html, /class="menu-icon-close"/);
  assert.match(css, /\.menu-button\[aria-expanded="true"\] \.menu-icon-open\{display:none\}/);
  assert.match(css, /\.menu-button\[aria-expanded="true"\] \.menu-icon-close\{display:block\}/);
  const menuJs = readFileSync(new URL("../menu.js", import.meta.url), "utf8");
  assert.match(menuJs, /aria-label", open \? "Close menu" : "Open menu"/);
  assert.match(menuJs, /event\.key === "Escape"/);
});
