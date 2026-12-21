import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const readSite = (file) => readFileSync(new URL(`../site/${file}`, import.meta.url), "utf8");
const home = readSite("index.html");
const calc = readSite("missed-call-cost-calculator/index.html");
const FORBIDDEN = /pay a dime|zero commitment|earth mover|ainexus360|netlify\.app|money-back|free trial|\$70k/i;

test("homepage hero and #pay offer lead with the locked First Deploy price", () => {
  const h1 = home.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/);
  assert.ok(h1, "homepage h1 present");
  assert.equal(h1[1].replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim(), "An AI front desk built around your business — $500 setup + $100/mo.");
  assert.match(home, /Stop losing customers to missed calls and manual intake/);
  assert.match(home, /70\+ live AI apps in production\./);
  assert.match(home, /id="pay"[\s\S]*Simple, fixed pricing/);
  assert.match(home, /id="pay"[\s\S]*Stop losing customers to missed calls\./);
  assert.match(home, /id="pay"[\s\S]*\$500 setup \+ \$100\/mo/);
  assert.match(home, /full-time desk salary or per-minute answering-service bills/);
  assert.match(home, /href="\/triage\?from=home-pay"[^>]*data-ph-cta="triage"[^>]*data-ph-from="home-pay"[^>]*>Book a free 30-minute call/);
  assert.match(home, /href="tel:\+13203356186"[^>]*data-ph-cta="demo-call"[^>]*data-ph-from="home-pay"[^>]*>Hear the live AI demo: \(320\) 335-6186/);
  assert.match(home, /id="pay"[\s\S]*?<a [^>]*href="\/consult"[^>]*>Running AI in production\? Explore enterprise services from AgentHive Inc/);
  assert.match(home, /#0B0D10/);
  assert.match(home, /#F7F5F0/);
  assert.doesNotMatch(home, FORBIDDEN);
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
