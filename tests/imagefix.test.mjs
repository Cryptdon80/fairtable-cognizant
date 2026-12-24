import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";

test("every local img src exists and is non-empty", () => {
  const pages = readdirSync(".").filter((name) => name.endsWith(".html"));
  let checked = 0;
  for (const page of pages) {
    const html = readFileSync(page, "utf8");
    for (const match of html.matchAll(/<img\b[^>]*\bsrc=["']([^"']+)["']/gi)) {
      const src = match[1].split(/[?#]/)[0];
      if (/^(?:https?:|data:|blob:)/i.test(src)) continue;
      const path = join(dirname(page), decodeURIComponent(src));
      assert.equal(existsSync(path), true, `${page} missing ${src}`);
      assert.ok(statSync(path).size > 0, `${page} empty ${src}`);
      checked += 1;
    }
  }
  assert.ok(checked >= 25, `expected site images, checked ${checked}`);
});

test("brief import screenshot is wide, contained and cache-busted", () => {
  const html = readFileSync("index.html", "utf8");
  const css = readFileSync("styles.css", "utf8");
  assert.match(html, /review98-5-brief-import-mobile-390\.png\?v=imagefix1224/);
  assert.match(css, /\.super-shot img\{[^}]*width:min\(340px,100%\)[^}]*object-fit:contain/);
});
