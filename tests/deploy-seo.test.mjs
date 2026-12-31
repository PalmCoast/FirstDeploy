import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { fieldLabel, formatUnknowns } from "../site/assets/field-label.js";
import { assertDeployJsonLd } from "../scripts/check-deploy-jsonld.mjs";
import { PLANS } from "../functions-src/deploy/commerce.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

test("deploy JSON-LD parses and matches the visible FAQ, including Stripe prices", () => {
  const html = read("site/deploy/index.html");
  const data = assertDeployJsonLd(html);
  assert.equal(html.match(/<script type="application\/ld\+json">/g).length, 1);
  const app = data["@graph"].find((n) => n["@type"] === "SoftwareApplication");
  assert.equal(app.offers[0].price, "49.00");
  assert.equal(app.offers[1].priceSpecification.price, "29.00");
  assert.equal(app.offers[2].priceSpecification.price, "199.00");
  assert.deepEqual(PLANS.keep_it.prices({}), [
    "price_1UkvzBFJWYd4pYuxQBmPBJJC",
    "price_1UkvzBFJWYd4pYuxTxZzutPa",
  ]);
  assert.deepEqual(PLANS.agency.prices({}), ["price_1UkvzCFJWYd4pYuxFh6PObhw"]);
  assert.match(html, /<h1>Always open\. Even when you're closed\.<\/h1>/);
  assert.match(html, /apple-touch-icon/);
  assert.match(html, /og:image:type" content="image\/png"/);
  assert.match(html, /ph_id/);
  assert.match(html, /All offers/);
});

test("sitemap, llms, and IndexNow key file", () => {
  const sitemap = read("site/sitemap.xml");
  assert.match(sitemap, /<loc>https:\/\/firstdeploy\.ai\/deploy\/<\/loc><lastmod>2026-12-15<\/lastmod>/);
  assert.equal(sitemap.includes("/deploy/preview/"), false);
  const newest = [...sitemap.matchAll(/<lastmod>(\d{4}-\d{2}-\d{2})<\/lastmod>/g)].map(([, date]) => date).sort().at(-1);
  assert.ok(newest);
  assert.ok(read("site/sitemap-index.xml").includes(`<lastmod>${newest}</lastmod>`));
  const llms = read("site/llms.txt");
  assert.match(llms, /## Deploy in 2 Minutes \(website chat assistant\)/);
  assert.match(llms, /https:\/\/firstdeploy\.ai\/deploy\//);
  assert.match(read("site/llms-full.txt"), /How much does it cost\?\nKeep It is \$49 one time to set up/);
  const keys = readdirSync(join(root, "site")).filter((name) => /^[0-9a-f]{32}\.txt$/.test(name));
  assert.equal(keys.length, 1);
  const key = keys[0].replace(/\.txt$/, "");
  assert.equal(read(`site/${keys[0]}`), key);
  assert.match(read("scripts/indexnow.sh"), /api\.indexnow\.org/);
  assert.match(read("netlify.toml"), /Cache-Control = "public, max-age=86400"/);
  assert.match(read("netlify.toml"), /\/deploy\/preview\/\*/);
  assert.match(read("site/_headers"), /\/deploy\/og-deploy\.png\s+  Cache-Control: public, max-age=86400/);
});

test("field labels never show a dotted key", () => {
  assert.equal(fieldLabel("profile.hours"), "opening hours");
  assert.equal(fieldLabel("profile.contact.phone"), "phone number");
  assert.equal(fieldLabel("profile.contact.email"), "email address");
  assert.equal(fieldLabel("profile.whatTheySell"), "what you sell");
  assert.equal(fieldLabel("profile.tone"), "the way you talk to customers");
  assert.equal(fieldLabel("profile.pricing"), "prices");
  assert.equal(fieldLabel("profile.someNewField"), "some new field");
  assert.equal(formatUnknowns([]), "");
  assert.equal(formatUnknowns(["profile.hours", "profile.contact.phone"]), "Not found on your site (we never guess): opening hours, phone number");
  assert.equal(fieldLabel("profile.contact.phone").includes("."), false);
});

test("attribution: buy_click carries product/price/page/utm; deploy funnel events fire", () => {
  const ph = read("site/assets/ph.js");
  assert.match(ph, /buy_click/);
  assert.match(ph, /BUY_PRICES/);
  assert.match(ph, /price_currency/);
  assert.match(ph, /whop/);
  assert.match(ph, /deploySuccess/);
  const helper = read("site/assets/buy-link-helper.js");
  assert.match(helper, /PRODUCT_PRICES/);
  assert.match(helper, /price_currency/);
  const deploy = read("site/deploy/index.html");
  for (const needle of ["preview_generated", "checkout_started", "demo_question_click", "deploy_keep_it", "deploy_agency", "Copy preview link"]) {
    assert.ok(deploy.includes(needle), needle);
  }
  assert.match(read("site/assets/deploy-buy.js"), /captureEvent/);
  const home = read("site/index.html");
  assert.match(home, /og-home-2027\.png/);
  assert.equal(home.includes("factory-hero.jpg"), false, "home OG must not use factory-hero");
  const starter = read("site/assets/starter-buy.js");
  assert.match(starter, /client_reference_id/);
  assert.match(starter, /fd-starter-2027/);
  assert.match(starter, /buy_click/);
});

test("new deploy copy avoids trial, guarantee, and competitor wording", () => {
  const html = read("site/deploy/index.html").toLowerCase();
  for (const banned of ["free trial", "money-back", "money back", "guarantee", "vagaro", "supersaas"]) {
    assert.equal(html.includes(banned), false, banned);
  }
  assert.equal(html.includes("free preview"), false);
});
