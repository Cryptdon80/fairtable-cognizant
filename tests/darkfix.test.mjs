import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

test("deal tools section has a full dark theme", () => {
  const css = readFileSync("super1224.css", "utf8");
  assert.match(css, /html\[data-theme="dark"\]\{--s24-card:#0d2a20;--s24-ink:#eef9ec/);
  assert.match(css, /html\[data-theme="dark"\] \.s24-head h2\{color:#eef9ec\}/);
  assert.match(css, /html\[data-theme="dark"\] \.s24-head p\{color:#c4e3cd;opacity:1\}/);
  assert.match(css, /html\[data-theme="dark"\] \.s24-kicker\{color:#8df0a7/);
  assert.match(css, /html\[data-theme="dark"\] \.s24-card\{[^}]*color:#eef9ec/);
  assert.match(css, /html\[data-theme="dark"\] \.s24 input[^{]*\{[^}]*background:#04120c[^}]*color:#eef9ec/);
});

test("persona cards and bento accents stay readable in dark mode", () => {
  const reviewfix = readFileSync("reviewfix.css", "utf8");
  assert.match(reviewfix, /html\[data-theme="dark"\] \.note-sky\{background:#57d977;color:#04120c\}/);
  assert.match(reviewfix, /html\[data-theme="dark"\] \.note-gold\{background:#f5b84c;color:#2a1602\}/);
  assert.match(reviewfix, /html\[data-theme="dark"\] \.review-bento em\{color:#8df0a7\}/);
});

test("every page cache-busts the dark fix stylesheets", () => {
  const pages = readdirSync(".").filter((name) => name.endsWith(".html"));
  assert.ok(pages.length >= 10);
  for (const page of pages) {
    const html = readFileSync(page, "utf8");
    assert.match(html, /styles\.css\?v=darkfix1225/, page);
    assert.match(html, /super1224\.css\?v=darkfix1225/, page);
    assert.match(html, /reviewfix\.css\?v=darkfix1225/, page);
  }
});
