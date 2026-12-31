import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const home = readFileSync(new URL("../site/index.html", import.meta.url), "utf8");
const privacy = readFileSync(new URL("../site/privacy.html", import.meta.url), "utf8");

test("homepage keeps investor and partner access request-only, with no public financials or overview PDF", () => {
  assert.match(home, /id="investors"/);
  assert.match(home, /Investors &amp; Strategic Partners/);
  assert.match(home, /AgentHive Inc \/ First Deploy \(Palm Coast, FL\) is open to select pre-seed investors and strategic partners by request only/);
  assert.match(home, /Request access — shared only after approval to discuss/);
  assert.match(home, /href="\/#investors"[^>]*>Investors &amp; Partners \(By Request\)/);
  assert.match(home, /name="investor-partner-request" method="POST" action="\/\?investor=received#investors" data-netlify="true" netlify-honeypot="bot-field"/);
  assert.match(home, /<input type="text" name="name" required/);
  assert.match(home, /<input type="email" name="email" required/);
  assert.match(home, /<input type="text" name="firm-role" required/);
  assert.match(home, /<select name="inquiry-type" required>/);
  assert.match(home, /Pre-Seed Investor/);
  assert.match(home, /Strategic or Referral Partner/);
  assert.match(home, /<textarea name="note"/);
  assert.match(home, /Request received — Daniel reviews every request personally and will reach out if approved to discuss/);
  assert.match(home, /mailto:daniel@agenthiveinc.com\?subject=Investor%20%2F%20Partner%20Access%20Request/);
  const section = home.match(/<section class="band(?: investors)?" id="investors"[\s\S]*?<\/section>/);
  assert.ok(section, "investors section present");
  assert.doesNotMatch(section[0], /\.pdf|SAFE terms|salary|valuation|cap table/i);
  assert.doesNotMatch(section[0], /#(?:f59e0b|d97706|ea580c|c2410c|b45309|f97316)|orange|amber|rust/i);
  assert.match(privacy, /investor or partner access request/);
});
