import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSite = (file) => readFileSync(new URL(`../site/${file}`, import.meta.url), "utf8");
const home = readSite("index.html");
const thanks = readSite("thanks.html");
const calc = readSite("missed-call-cost-calculator/index.html");
const FORBIDDEN = /pay a dime|zero commitment|earth mover|ainexus360|netlify\.app|money-back|free trial|\$70k/i;
const STRIPE = "https://buy.stripe.com/28E4gz2Es5yPdL7gOK2ZO2w";

test("homepage hero and offer lead with First Deploy Starter at $397", () => {
  const h1 = home.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  assert.ok(h1, "homepage h1 present");
  assert.equal(h1[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(), "One working AI automation for your business.");
  assert.match(home, /\$397/);
  assert.match(home, /id="how"/);
  assert.match(home, /15-minute intake/);
  assert.match(home, /Live in 5 business days/);
  assert.match(home, /Need more\? AgentHive builds start at \$2,500, monthly care from \$500\/month/);
  assert.match(home, /href="https:\/\/agenthiveinc\.com"/);
  const buyHrefs = [...home.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>/g)]
    .map(([, href]) => href)
    .filter((href) => /buy|Buy/.test(href) || href.includes("stripe.com") || href.includes("whop.com"));
  const labeledBuys = [...home.matchAll(/<a\b[^>]*href="([^"]+)"[^>]*>[^<]*Buy/g)].map(([, href]) => href);
  assert.ok(labeledBuys.length >= 3, "homepage has buy buttons");
  for (const href of labeledBuys) {
    assert.equal(href.startsWith(STRIPE), true, href);
  }
  assert.equal(home.includes("whop.com"), false);
  assert.doesNotMatch(home, /\$3,500/);
  assert.doesNotMatch(home, FORBIDDEN);
  assert.match(home, /src="\/assets\/starter-buy\.js"/);
  assert.match(home, /data-posthog-project="598301"/);
});

test("thanks page tells buyers what happens next", () => {
  assert.match(thanks, /Thank you/);
  assert.match(thanks, /within 1 business day/);
  assert.match(thanks, /intake questions/);
  assert.match(thanks, /\+1 320-335-6186/);
  assert.doesNotMatch(thanks, /\$3,500|whop\.com|Sprint|Retainer/);
});

test("missed-call calculator defaults to the local service preset and sends results to #pay", () => {
  const presets = [...calc.matchAll(/<button type="button" data-preset="([^"]+)" aria-pressed="(true|false)">([^<]+)<\/button>/g)];
  assert.deepEqual(
    presets.map(([, key, pressed, label]) => ({ key, pressed, label })),
    [
      { key: "local", pressed: "true", label: "Call-driven local or service business" },
      { key: "agency", pressed: "false", label: "Agency or professional-services firm" },
      { key: "saas", pressed: "false", label: "Sales-led SaaS team" },
    ],
  );
  assert.match(calc, /setPreset\('local'\)/);
  assert.match(calc, /href="\/#pay"[^>]*data-ph-from="calc-result"[^>]*>First Deploy answers those calls for \$500 setup \+ \$100\/mo — see pricing and book a free 30-minute call\./);
  assert.match(calc, /Get a free AI Spend Assessment/);
  assert.doesNotMatch(calc, /Other field-service or owner-run business/);
});
