import test from "node:test";
import fs from "node:fs";
import assert from "node:assert/strict";

const page = fs.readFileSync("public/site/index.html", "utf8");
const photos = ["gen3-800.webp", "gen3-1400.webp", "mother.webp", "farm.webp"];

test("the home page family photos are small, described and on a light ground (owner, 29 Dec 2026)", () => {
  for (const name of photos) {
    const size = fs.statSync(`public/site/img/people/${name}`).size;
    assert.ok(size < 200_000, `${name} is ${size} bytes`);
  }
  for (const img of page.match(/<img class="lf-cut"[^>]*>/g) ?? []) assert.match(img, /alt="[^"]{20,}"/);
  assert.equal((page.match(/<img class="lf-cut"/g) ?? []).length, 3);
  assert.match(page, /srcset="\/site\/img\/people\/gen3-800\.webp 800w/);
  assert.doesNotMatch(page, /<section id="security"[^>]*background: #2B1714/);
});

test("the quote stands alone and is never attributed to anyone pictured", () => {
  const quote = page.slice(page.indexOf('class="lf-quote"'), page.indexOf("</section>", page.indexOf('class="lf-quote"')));
  assert.match(quote, /find what I've left for them/);
  assert.doesNotMatch(quote, /<img|—\s*[A-Z][a-z]+/);
});
