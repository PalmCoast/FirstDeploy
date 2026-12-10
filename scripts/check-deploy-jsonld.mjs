// Fail the build if /deploy/ JSON-LD is missing, unparseable, or out of
// step with the visible FAQ. Run from the repo root:
//   node scripts/check-deploy-jsonld.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function loadDeployJsonLd(html) {
  const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  if (blocks.length !== 1) {
    throw new Error(`expected exactly 1 JSON-LD block on /deploy/, found ${blocks.length}`);
  }
  let data;
  try {
    data = JSON.parse(blocks[0][1]);
  } catch (e) {
    throw new Error(`JSON-LD failed to parse: ${e.message}`);
  }
  if (!data || data["@context"] !== "https://schema.org" || !Array.isArray(data["@graph"])) {
    throw new Error("JSON-LD must be a schema.org @graph");
  }
  return data;
}

function visibleFaqs(html) {
  const section = html.match(/<section id="faq"[\s\S]*?<\/section>/);
  if (!section) throw new Error("visible FAQ section #faq is missing");
  const pairs = [...section[0].matchAll(/<h3>([\s\S]*?)<\/h3>\s*<p>([\s\S]*?)<\/p>/g)];
  if (pairs.length !== 8) throw new Error(`expected 8 visible FAQs, found ${pairs.length}`);
  return pairs.map((m) => ({
    q: m[1].replace(/\s+/g, " ").trim(),
    a: m[2].replace(/\s+/g, " ").trim(),
  }));
}

export function assertDeployJsonLd(html) {
  const data = loadDeployJsonLd(html);
  const byType = (t) => data["@graph"].filter((n) => n["@type"] === t);
  const page = byType("WebPage")[0];
  const app = byType("SoftwareApplication")[0];
  const org = byType("Organization")[0];
  const faq = byType("FAQPage")[0];
  if (!page || !app || !org || !faq) throw new Error("JSON-LD graph is missing WebPage, SoftwareApplication, Organization, or FAQPage");
  if (page.isPartOf?.["@id"] !== "https://firstdeploy.ai/#website") throw new Error("WebPage isPartOf must reuse the homepage website id");
  if (org["@id"] !== "https://agenthiveinc.com/#organization") throw new Error("Organization @id must match the homepage");
  if (org.telephone) throw new Error("Organization must not include telephone");
  if (org.address?.streetAddress) throw new Error("Organization must not include a street address");
  const bannedType = (node) => {
    if (!node || typeof node !== "object") return false;
    if (Array.isArray(node)) return node.some(bannedType);
    const type = node["@type"];
    if (type === "AggregateRating" || type === "Review" || type === "Rating") return true;
    if (Object.prototype.hasOwnProperty.call(node, "aggregateRating") || Object.prototype.hasOwnProperty.call(node, "review")) return true;
    return Object.values(node).some(bannedType);
  };
  if (bannedType(data)) throw new Error("JSON-LD must not include ratings or reviews");

  const meta = html.match(/<meta name="description" content="([^"]*)"/);
  if (!meta || meta[1] !== page.description) throw new Error("meta description must match WebPage description");

  const visible = visibleFaqs(html);
  const entities = faq.mainEntity || [];
  if (entities.length !== visible.length) throw new Error("FAQPage question count does not match the page");
  visible.forEach((item, i) => {
    const node = entities[i];
    if (node?.name !== item.q || node?.acceptedAnswer?.text !== item.a) {
      throw new Error(`FAQ ${i + 1} JSON-LD text does not match the visible question and answer`);
    }
  });

  const cost = visible.find((item) => item.q === "How much does it cost?");
  if (!cost) throw new Error("pricing FAQ is missing");
  const expected = "Keep It is $49 one time to set up, then $29 a month. Agency is $199 a month and covers up to 10 client sites. You see your preview before you pay anything.";
  if (cost.a !== expected) throw new Error("pricing FAQ does not match the Stripe amounts used in code ($49 setup, $29/mo, $199/mo)");

  const offers = app.offers || [];
  const setup = offers.find((o) => o.name === "Keep It: one-time setup");
  const monthly = offers.find((o) => o.name === "Keep It: monthly");
  const agency = offers.find((o) => o.name === "Agency: up to 10 client sites");
  if (setup?.price !== "49.00" || setup?.priceCurrency !== "USD") throw new Error("Keep It setup offer must be 49.00 USD");
  if (monthly?.priceSpecification?.price !== "29.00" || monthly?.priceSpecification?.priceCurrency !== "USD") throw new Error("Keep It monthly offer must be 29.00 USD");
  if (agency?.priceSpecification?.price !== "199.00" || agency?.priceSpecification?.priceCurrency !== "USD") throw new Error("Agency offer must be 199.00 USD");
  return data;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    assertDeployJsonLd(readFileSync(join(root, "site/deploy/index.html"), "utf8"));
  } catch (e) {
    console.error(e.message || e);
    process.exit(1);
  }
}
