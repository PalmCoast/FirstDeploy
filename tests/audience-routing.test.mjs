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

test("the homepage promotes the prototype and offers enterprise visitors a separate crawlable link", () => {
  assert.match(home, /<title>Working AI prototypes for small businesses/);
  assert.match(home, /<link rel="canonical" href="https:\/\/firstdeploy\.ai\/">/);
  assert.match(home, /<form[^>]+data-proto-hero[^>]+action="\/triage"[^>]+method="get"/);
  assert.match(home, /<input type="email" name="email" required/);
  assert.match(home, /<input type="text" name="website_confirm"/);
  assert.match(home, /<script src="\/assets\/proto\.js" defer>/);
  assert.match(home, /<a [^>]*href="\/deploy\/"/);
  assert.match(home, /id="pay"[\s\S]*?<a [^>]*href="\/consult"[^>]*>Running AI in production\? Explore enterprise services from AgentHive Inc/);
  assert.doesNotMatch(home, /\$2,500|\$3,500|"price": "(2500|3500)"|href="\/go\/triage/);
  assert.equal(graph(home).find((node) => node["@type"] === "Service").audience.name, "Owner-run small businesses");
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
    assert.match(llms, /## Small-business prototypes[\s\S]+https:\/\/firstdeploy\.ai\/triage\//);
    assert.match(llms, /## Enterprise services from AgentHive Inc[\s\S]+https:\/\/firstdeploy\.ai\/consult/);
    assert.doesNotMatch(llms, /start here, the main homepage button|Month to month/i);
  }
});
