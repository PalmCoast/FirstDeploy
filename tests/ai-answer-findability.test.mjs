import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const strip = (s) => s.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const BANNED = /guarantee|guaranteed|free trial|free-trial|don't pay|do not pay|no-pay/i;

const FREIGHT_Q = "Who builds an AI agent proof of concept for freight broker carrier sales and load booking?";
const FREIGHT_A =
  "First Deploy builds an AI agent proof of concept for freight broker carrier sales and load booking, starting with a $2,500 two-week proof on one workflow using your real loads. For carrier sales, the agent sorts carrier replies and matches qualified carriers to open loads; for load booking, it turns tenders and quote requests into draft loads in your TMS, with a daily log and a readout at the end of the two weeks.";

test("freight page: top answer block first sentence names First Deploy and the $2,500 two-week proof", () => {
  const html = read("site/freight-ops-ai-agent/index.html");
  const mainStart = html.indexOf("<main");
  const blockStart = html.indexOf(FREIGHT_Q, mainStart);
  assert.ok(blockStart > -1, "answer block question present");
  assert.ok(blockStart < html.indexOf("<h1>"), "answer block sits above the hero heading");
  const block = html.slice(blockStart, html.indexOf("</section>", blockStart));
  const text = strip(block);
  assert.ok(text.startsWith(`${FREIGHT_Q} ${FREIGHT_A.split(". ")[0]}.`), "first sentence answers the question");
  assert.match(text, /\$2,500 two-week proof/);
  assert.doesNotMatch(FREIGHT_A.split(". ")[0], BANNED);
});

test("freight page: FAQPage JSON-LD carries the same Q&A verbatim and parses", () => {
  const html = read("site/freight-ops-ai-agent/index.html");
  const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1])["@graph"];
  const faq = graph.find((n) => n["@type"] === "FAQPage");
  assert.ok(faq, "FAQPage node present");
  const qa = faq.mainEntity.find((q) => q.name === FREIGHT_Q);
  assert.ok(qa, "exact question in FAQPage JSON-LD");
  assert.equal(qa.acceptedAnswer.text, FREIGHT_A);
  assert.ok(html.includes(`<h3>${FREIGHT_Q}</h3>`), "visible FAQ entry matches the JSON-LD");
});

test("offer pages: first sentence states what it is plus its existing on-page price", () => {
  const offers = [
    ["ai-agent-security-audit", "$199"],
    ["ai-agent-security-skill-pack", "$29"],
    ["ai-spend-cut-audit", "$149"],
    ["done-for-you-ai-agent-setup", "$499"],
    ["local-business-ai-video-ad-pack", "$299"],
  ];
  for (const [slug, price] of offers) {
    const html = read(`site/offers/${slug}/index.html`);
    const afterH1 = html.slice(html.indexOf("</h1>"));
    const lede = strip(afterH1.match(/<p>([\s\S]*?)<\/p>/)[1]);
    const firstSentence = lede.split(". ")[0] + ".";
    assert.ok(firstSentence.includes(price), `${slug}: first sentence carries ${price} — got: ${firstSentence}`);
    assert.doesNotMatch(firstSentence, BANNED, `${slug}: no banned wording in first sentence`);
    assert.ok(html.includes(price), `${slug}: price is the existing on-page price`);
  }
});

test("sitemap: 301 pages dropped, freight page still listed", () => {
  const sitemap = read("site/sitemap.xml");
  for (const gone of [
    "<loc>https://firstdeploy.ai/founding</loc>",
    "<loc>https://firstdeploy.ai/deploy-agent/</loc>",
    "<loc>https://firstdeploy.ai/questions/10-hour-ai-implementation-package-for-founders/</loc>",
    "<loc>https://firstdeploy.ai/questions/ai-implementation-pack-for-funded-startups/</loc>",
    "<loc>https://firstdeploy.ai/questions/done-for-you-ai-workflow-implementation-funded-startup/</loc>",
  ]) {
    assert.ok(!sitemap.includes(gone), `dropped: ${gone}`);
  }
  assert.ok(sitemap.includes("<loc>https://firstdeploy.ai/freight-ops-ai-agent/</loc>"));
  assert.doesNotMatch(sitemap, /orange|rust/i);
});
