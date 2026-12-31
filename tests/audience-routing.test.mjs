import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import go from "../functions/go.mjs";

const readSite = (file) => readFileSync(new URL(`../site/${file}`, import.meta.url), "utf8");
const home = readSite("index.html");
const consult = readSite("consult.html");
const prototype = readSite("triage/index.html");
const graph = (html) => JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];
const domain = "https://firstdeploy.ai";

test("the homepage sells First Deploy Starter and keeps the free call route", () => {
  assert.match(home, /<title>First Deploy Starter: one working AI automation for \$397<\/title>/);
  assert.match(home, /<link rel="canonical" href="https:\/\/firstdeploy\.ai\/">/);
  assert.match(home, /href="https:\/\/buy\.stripe\.com\/28E4gz2Es5yPdL7gOK2ZO2w"/);
  assert.match(home, /href="\/triage/);
  assert.match(home, /Our agents swarm in the hive, if you can dream it we can build it or fix it/);
  assert.match(home, /\+1 320-335-6186/);
  assert.doesNotMatch(home, /\$3,500|\$500 setup|whop\.com/i);
  assert.equal(graph(home).find((node) => node["@type"] === "Service").audience.name, "Small and mid-size local businesses");
  assert.match(prototype, /<meta name="robots" content="noindex, follow">/);
  assert.match(prototype, /id="proto-triage"/);
  assert.match(prototype, /<script src="\/assets\/proto\.js" defer>/);
  assert.match(readSite("_redirects"), /^\/triage\s+\/triage\/index\.html\s+200!$/m);
});

test("enterprise pages book the existing calendar, never the prototype scope form", async () => {
  assert.match(consult, /<link rel="canonical" href="https:\/\/firstdeploy\.ai\/consult">/);
  assert.match(consult, /<meta name="robots" content="index, follow">/);
  assert.match(consult, /AI FinOps, Agent Reliability &amp; Fractional AI Operations/);
  assert.match(consult, /href="\/go\/triage\?from=consult-hero"[^>]*>Book an enterprise triage call/);
  assert.match(consult, /href="https:\/\/agenthiveinc\.com\/concierge"/);
  assert.match(consult, /id="bill" name="ai-bill" method="POST" action="\/\?bill=sent" data-netlify="true" netlify-honeypot="bot-field" enctype="multipart\/form-data"/);
  assert.match(consult, /src="\/assets\/bill\.js"/);
  assert.doesNotMatch(consult, /data-proto-hero|id="proto-triage"|agenthiveinc\.com\/assessment|first (3 months|30 days)|month to month/i);
  assert.equal(graph(consult).find((node) => node["@type"] === "Service").provider["@id"], "https://agenthiveinc.com/#organization");
  for (const file of ["consult.html", "guides/index.html", "send-your-bill/index.html", "sample-audit/index.html", "freight-ops-ai-agent/index.html", "ai-agent-usage-audit/index.html", "questions/hire-forward-deployed-engineer-b2b-ai-product-live/index.html"]) {
    const body = readSite(file);
    assert.match(body, /href="\/go\/triage\b/, file);
    assert.doesNotMatch(body, /href="(?:https:\/\/firstdeploy\.ai)?\/triage\b/, file);
  }
  // HEAD exercises the actual function without recording any analytics or booking.
  const res = await go(new Request(`${domain}/go/triage?from=consult-hero`, { method: "HEAD" }), {});
  assert.equal(res.status, 302);
  assert.match(res.headers.get("location"), /^https:\/\/calendar\.google\.com\/calendar\/appointments\/schedules\//);
});

test("discovery files distinguish the two audiences and omit noindex routes from the sitemap", () => {
  const sitemap = readSite("sitemap.xml");
  for (const path of ["/", "/about", "/consult", "/deploy/"]) {
    assert.ok(sitemap.includes(`<loc>${domain}${path}</loc>`));
  }
  assert.doesNotMatch(sitemap, /<loc>https:\/\/firstdeploy\.ai\/triage\/?<\/loc>/);
  for (const file of ["llms.txt", "llms-full.txt"]) {
    const llms = readSite(file);
    if (file === "llms.txt") {
      assert.match(llms, /## Small-business prototypes[\s\S]+https:\/\/firstdeploy\.ai\/triage\//);
    } else {
      assert.match(llms, /## Small-business prototypes[\s\S]+https:\/\/firstdeploy\.ai\/triage\//);
    }
    assert.match(llms, /## Enterprise services from AgentHive Inc[\s\S]+https:\/\/firstdeploy\.ai\/consult/);
    assert.doesNotMatch(llms, /start here, the main homepage button|Month to month/i);
  }
});
