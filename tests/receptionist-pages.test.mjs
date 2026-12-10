import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CITIES, INDUSTRIES } from "../scripts/receptionist-copy.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (rel) => readFileSync(join(root, rel), "utf8");

const BANNED = [
  "free trial",
  "money-back",
  "money back",
  "guarantee",
  "vagaro",
  "supersaas",
  "intercom",
  "zendesk",
  "muse",
  "ai-generated",
  "ai generated",
];

test("city pages, demos, sitemap, and footer links", () => {
  const sitemap = read("site/sitemap.xml");
  const bodies = [];
  assert.equal(CITIES.length >= 25, true);
  assert.equal(CITIES[0].slug, "palm-coast");
  assert.equal(INDUSTRIES.length, 6);
  for (const industry of INDUSTRIES) {
    for (const city of CITIES) {
      const rel = `site/ai-receptionist/${industry.slug}/${city.slug}/index.html`;
      const html = read(rel);
      bodies.push(html.replace(/\s+/g, " "));
      assert.match(html, /<link rel="canonical" href="https:\/\/firstdeploy\.ai\/ai-receptionist\//);
      assert.match(html, /<meta property="og:image" content="https:\/\/firstdeploy\.ai\/deploy\/og-deploy\.png">/);
      assert.match(html, /twitter:card" content="summary_large_image"/);
      assert.match(html, /"@type":"FAQPage"/);
      assert.match(html, /href="\/deploy"/);
      assert.match(html, new RegExp(`href="/demos/${industry.demoId}/"`));
      assert.match(html, /<h1>/);
      assert.match(sitemap, new RegExp(`https://firstdeploy\\.ai/ai-receptionist/${industry.slug}/${city.slug}/`));
      const lower = html.toLowerCase();
      for (const word of BANNED) assert.equal(lower.includes(word), false, `${rel} ${word}`);
      assert.equal(/\borange\b|\brust\b|#f97316|#ea580c/i.test(html), false, rel);
      assert.equal(/\bmuse\b/i.test(html), false, rel);
    }
    const demo = read(`site/demos/${industry.demoId}/index.html`);
    assert.match(demo, /Example business\. Not a real company\./);
    assert.match(demo, /does not call, text, or email anyone/);
    assert.match(demo, /data-endpoint="\/api\/deploy\/demo-chat"/);
    assert.match(demo, /\.example/);
    assert.match(sitemap, new RegExp(`https://firstdeploy\\.ai/demos/${industry.demoId}/`));
  }
  assert.equal(new Set(bodies).size, bodies.length);
  assert.match(sitemap, /https:\/\/firstdeploy\.ai\/ai-receptionist\/<\/loc>/);
  const redirects = read("site/_redirects");
  assert.equal(redirects.includes("/ai-receptionist/*"), false);
  assert.equal(redirects.includes("/ai-receptionist/hvac/*"), false);
  assert.match(redirects, /\/ai-receptionist\/hvac\s+https:\/\/agenthiveinc.com\/concierge\s+301!/);
  assert.match(redirects, /\/ai-receptionist\/plumbers\s+https:\/\/agenthiveinc.com\/concierge\s+301!/);
  assert.match(read("site/ai-receptionist-for-growing-teams/index.html"), /<html/i);
  assert.match(read("site/index.html"), /href="\/ai-receptionist\/"/);
  assert.match(read("site/deploy/index.html"), /href="\/ai-receptionist\/"/);
  assert.match(read("site/ai-receptionist/index.html"), /<h1>AI receptionist pages by industry and city<\/h1>/);
  const count = 1 + INDUSTRIES.length * CITIES.length + INDUSTRIES.length;
  const locs = sitemap.match(/ai-receptionist|\/demos\//g);
  assert.ok(locs.length >= count);
});
