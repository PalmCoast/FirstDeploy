// Live test CLI for the phase-1 deploy engine (no Netlify/Blobs needed).
//   node scripts/deploy-live-test.mjs [url ...]
// Defaults to the four PR test sites. Uses XAI_API_KEY/XAI_MODEL from the
// environment when set; otherwise the deterministic extractor. Writes
// deploy-test-results/<slug>.json per site and prints a timing table.
import { mkdir, rm, writeFile } from "node:fs/promises";
import { assessReadability, assembleKit, crawlSite, extractFacts, finalizeKit } from "../functions-src/deploy/shared.mjs";
import { generateKitWithLlm, xaiConfig } from "../functions-src/deploy/llm.mjs";

const DEFAULT_URLS = [
  "https://renwater.com",
  "https://www.discounttire.com/store/fl/palm-coast",
  "https://www.smalltownrootsorganicsalon.com",
  "https://tonystouchauto.com",
];

const urls = process.argv.slice(2).length ? process.argv.slice(2) : DEFAULT_URLS;
const cfg = xaiConfig();
const slugOf = (u) =>
  new URL(u).hostname.replace(/^www\./, "").split(".")[0].replace(/[^a-z0-9]+/gi, "-").toLowerCase() +
  (new URL(u).pathname !== "/" ? "-" + new URL(u).pathname.replace(/\//g, "-").replace(/^-|-$/g, "") : "");

await mkdir("deploy-test-results", { recursive: true });
const rows = [];

for (const url of urls) {
  const t0 = Date.now();
  const slug = slugOf(url);
  try {
    const crawl = await crawlSite(new URL(url));
    const tE = Date.now();
    const facts = extractFacts(crawl.pages, crawl.rootUrl);
    const extractMs = Date.now() - tE;
    const readability = assessReadability(facts, facts.extractedFaqs.length);
    if (!readability.readable) {
      await rm(`deploy-test-results/${slug}.json`, { force: true });
      rows.push({ slug, url, ok: false, code: "site_unreadable", strong: readability.strong, missing: readability.missing, totalMs: Date.now() - t0 });
      console.error(`SITE UNREADABLE ${slug} strong=[${readability.strong.join(", ")}] missing=[${readability.missing.join(", ")}]`);
      continue;
    }
    let llmRaw = null;
    let llmError = null;
    let llmMs = 0;
    let usage = null;
    if (cfg.apiKey) {
      const tL = Date.now();
      try {
        llmRaw = await generateKitWithLlm({ facts, pages: crawl.pages, cfg });
        usage = llmRaw.grounding?.usage || null;
      } catch (e) {
        llmError = String(e?.message || e).slice(0, 160);
        console.error(`LLM KIT GENERATION FAILED model=${cfg.generateModel || cfg.model} — falling back to deterministic kit. error=${llmError}`);
      }
      llmMs = Date.now() - tL;
    }
    const kit = assembleKit({ facts, crawl, llmRaw, llmError, model: cfg.generateModel || cfg.model });
    const timings = {
      robotsMs: crawl.timings.robotsMs,
      crawlMs: crawl.timings.crawlMs,
      extractMs,
      llmMs,
      pagesFetched: crawl.crawlReport.filter((r) => r.status >= 200 && r.status < 300).length,
      bytesFetched: crawl.crawlReport.reduce((s, r) => s + (r.bytes || 0), 0),
      totalMs: Date.now() - t0,
    };
    kit.id = `dk_${slug}`;
    kit.testUrl = url;
    finalizeKit(kit, crawl, timings, facts);
    if (usage) kit.grounding.usage = usage;
    const file = `deploy-test-results/${slug}.json`;
    await writeFile(file, JSON.stringify(kit, null, 2) + "\n");
    rows.push({ slug, url, ok: true, ...timings, faqs: kit.faqs.length, unknowns: kit.unknowns.length, llm: kit.grounding.llmUsed, file });
    console.log(`OK  ${slug}  total=${timings.totalMs}ms crawl=${timings.crawlMs}ms pages=${timings.pagesFetched} faqs=${kit.faqs.length} unknowns=${kit.unknowns.join(",") || "none"} llm=${kit.grounding.llmUsed}${llmError ? " llmError=" + llmError : ""}`);
  } catch (e) {
    rows.push({ slug, url, ok: false, error: String(e?.message || e), code: e?.code || "" });
    console.log(`ERR ${slug}  ${e?.code || ""} ${String(e?.message || e).slice(0, 160)}`);
  }
}

await writeFile("deploy-test-results/summary.json", JSON.stringify({ generatedAt: new Date().toISOString(), llmModel: cfg.apiKey ? cfg.model : null, rows }, null, 2) + "\n");
console.log("\nsummary -> deploy-test-results/summary.json");
