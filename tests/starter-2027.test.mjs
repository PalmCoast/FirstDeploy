import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

function walk(dir, acc = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, acc);
    else acc.push(full);
  }
  return acc;
}

test("offer pages have no Whop checkout links", () => {
  const offersDir = new URL("../site/offers/", import.meta.url);
  const files = walk(offersDir.pathname).filter((f) => f.endsWith(".html"));
  assert.ok(files.length > 0);
  for (const file of files) {
    const html = readFileSync(file, "utf8");
    assert.equal(html.includes("whop.com"), false, file);
  }
});

test("homepage buy buttons resolve to the Starter Stripe link", () => {
  const home = read("../site/index.html");
  const hrefs = [...home.matchAll(/href="(https:\/\/buy\.stripe\.com\/[^"]+)"/g)].map(([, href]) => href);
  assert.ok(hrefs.length >= 3);
  for (const href of hrefs) {
    assert.equal(href, "https://buy.stripe.com/28E4gz2Es5yPdL7gOK2ZO2w");
  }
  assert.equal(home.includes("$3,500"), false);
  assert.equal(home.includes("$2,500 sprint"), false);
});

test("starter buy helper documents the required checkout params and event", () => {
  const js = read("../site/assets/starter-buy.js");
  assert.match(js, /client_reference_id/);
  assert.match(js, /direct/);
  assert.match(js, /utm_source/);
  assert.match(js, /buy_click/);
  assert.match(js, /offer: OFFER/);
  assert.match(js, /fd-starter-2027/);
});
