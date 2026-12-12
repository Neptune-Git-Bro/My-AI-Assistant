import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");

test("frontend uses one cinematic Neptune splash", () => {
  assert.equal((html.match(/id="splash"/g) || []).length, 1);
  assert.match(html, /class="splash-emblem"[^>]*src="\/neptune-emblem\.webp"/);
  assert.match(html, /id="splashFallback"/);
  assert.match(html, /onerror="this\.hidden=true/);
});

test("frontend keeps reduced-motion support", () => {
  assert.match(html, /prefers-reduced-motion\s*:\s*reduce/i);
  assert.match(html, /\.splash-intro[^}]*animation:none\s*!important/s);
});

test("frontend defines the blue-violet Neptune palette", () => {
  assert.match(html, /--accent:\s*#70c9ff/i);
  assert.match(html, /linear-gradient\(115deg,#4d91ff 0%,#7167f5 58%,#9b72ef 100%\)/i);
});

test("splash is decorative to assistive technology", () => {
  assert.match(html, /class="splash" id="splash" aria-hidden="true"/);
});
