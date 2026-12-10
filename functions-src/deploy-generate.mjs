// POST /api/deploy/generate  { url, company_website? }  ->  { id, previewUrl, kit, timings, cached }
// Phase 1 engine entry point: validate -> rate-limit -> crawl -> extract -> (LLM) -> ground -> store.
// Without XAI_API_KEY the deterministic extractor builds the kit; the endpoint still succeeds.
import { getStore } from "@netlify/blobs";
import {
  CAPS, DeployError, assessReadability, assembleKit, cacheKeyFor, cachedKitUsable, crawlSite, extractFacts, finalizeKit,
  rateLimit, clientIp, validateBusinessUrl,
} from "./deploy/shared.mjs";
import { generateKitWithLlm, xaiConfig } from "./deploy/llm.mjs";

const JSON_H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };
const errRes = (e) =>
  new Response(JSON.stringify({ error: e?.message || "Something went wrong.", code: e?.code || "internal" }), {
    status: e instanceof DeployError ? e.status : 500,
    headers: JSON_H,
  });

function store() {
  return getStore({ name: "deploy-kits", consistency: "strong" });
}

function originOk(req) {
  const origin = req.headers.get("origin");
  if (!origin) return true; // server-to-server / curl
  try {
    const o = new URL(origin);
    const host = new URL(req.url).hostname;
    return o.hostname === host || /(^|\.)firstdeploy\.ai$/i.test(o.hostname) || /\.netlify\.app$/i.test(o.hostname);
  } catch {
    return false;
  }
}

export default async (req, context) => {
  const t0 = Date.now();
  try {
    if (req.method !== "POST") return errRes(new DeployError(405, "Method not allowed.", "method"));
    const bodyText = await req.text();
    if (bodyText.length > 8192) return errRes(new DeployError(413, "Request too large.", "body_too_large"));
    let body;
    try {
      body = JSON.parse(bodyText || "{}");
    } catch {
      return errRes(new DeployError(400, "Request body must be JSON.", "bad_json"));
    }
    if (body.company_website) return errRes(new DeployError(403, "Ignored.", "honeypot"));
    const wantToken = process.env.DEPLOY_TEST_TOKEN || "";
    if (wantToken && req.headers.get("x-deploy-token") !== wantToken)
      return new Response(JSON.stringify({ error: "This internal test endpoint needs a token.", code: "needs_token", needsToken: true }), { status: 401, headers: JSON_H });
    if (!originOk(req)) return errRes(new DeployError(403, "Cross-origin generation is not allowed.", "origin"));

    const url = validateBusinessUrl(body.url);
    const kits = store();
    const ip = clientIp(req, context);

    // Cache: same URL generated in the last 24h returns the stored kit (saves crawl + LLM cost).
    // The key is versioned with the engine version, and a cached kit is only served
    // if it is current-version AND readable — stale/pre-fix thin kits fall through
    // to a fresh crawl (which 422s if the site is still unreadable).
    const urlKey = cacheKeyFor(url.toString());
    try {
      const cached = await kits.get(urlKey, { type: "json" });
      if (cached?.id && Date.now() - (cached.ts || 0) < 24 * 3600 * 1000) {
        const kit = await kits.get(cached.id, { type: "json" });
        if (cachedKitUsable(kit))
          return Response.json({ id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, kit, timings: kit.timings, cached: true }, { headers: JSON_H });
      }
    } catch {}

    const perHour = Number(process.env.DEPLOY_RATE_GENERATE_PER_HOUR) || CAPS.generatePerIpPerHour;
    const dayCap = Number(process.env.DEPLOY_DAILY_CAP) || CAPS.dailyGenerateCap;
    const rl = await rateLimit(kits, "generate", ip, perHour, 3600 * 1000);
    if (!rl.ok)
      return new Response(JSON.stringify({ error: "Too many runs from this connection. Please wait a bit and try again.", code: "rate_limited", retryAfterMs: rl.resetAt - Date.now() }), { status: 429, headers: { ...JSON_H, "retry-after": String(Math.ceil((rl.resetAt - Date.now()) / 1000)) } });
    const rlDay = await rateLimit(kits, "generate-day", ip, dayCap, 24 * 3600 * 1000);
    if (!rlDay.ok)
      return new Response(JSON.stringify({ error: "Daily test-run limit reached. Please try again tomorrow.", code: "daily_cap" }), { status: 429, headers: JSON_H });

    const crawl = await crawlSite(url);
    const tExtract = Date.now();
    const facts = extractFacts(crawl.pages, crawl.rootUrl);
    const extractMs = Date.now() - tExtract;

    // JS-shell sites: even after the embedded-JSON tier there may be nothing
    // trustworthy to build from. Say so clearly instead of storing an empty kit.
    const readability = assessReadability(facts, facts.extractedFaqs.length);
    if (!readability.readable) {
      console.error(
        `deploy-generate: SITE UNREADABLE url=${url.hostname} strong=[${readability.strong.join(", ")}] missing=[${readability.missing.join(", ")}] pages=${crawl.crawlReport.length}`
      );
      return new Response(
        JSON.stringify({
          error:
            "We couldn't read enough of this site to build a reliable kit. Many modern sites load their content with JavaScript after the page loads, so our polite crawler only saw an empty shell — and we won't guess the missing details.",
          code: "site_unreadable",
          needs: [
            "A page whose HTML already contains the business text — try the homepage, or an /about, /services or /contact page the site serves as plain HTML.",
            "Or paste your key pages as text in the public form (phase 2).",
          ],
          missing: readability.missing,
          found: readability.strong,
        }),
        { status: 422, headers: JSON_H }
      );
    }

    const cfg = xaiConfig();
    let llmRaw = null;
    let llmMs = 0;
    let llmError = null;
    if (cfg.apiKey) {
      const tLlm = Date.now();
      try {
        llmRaw = await generateKitWithLlm({ facts, pages: crawl.pages, cfg });
      } catch (e) {
        llmError = String(e?.message || "LLM failed").slice(0, 160);
        console.error(
          `deploy-generate: LLM KIT GENERATION FAILED model=${cfg.model} — falling back to deterministic kit (check XAI_API_KEY / XAI_MODEL; a 404 usually means the model id does not exist). error=${llmError}`
        );
      }
      llmMs = Date.now() - tLlm;
    }
    const kit = assembleKit({ facts, crawl, llmRaw, llmError, model: cfg.model });

    const timings = {
      robotsMs: crawl.timings.robotsMs,
      crawlMs: crawl.timings.crawlMs,
      extractMs,
      llmMs,
      pagesFetched: crawl.crawlReport.filter((r) => r.status >= 200 && r.status < 300).length,
      bytesFetched: crawl.crawlReport.reduce((s, r) => s + (r.bytes || 0), 0),
      totalMs: Date.now() - t0,
    };
    kit.id = `dk_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    finalizeKit(kit, crawl, timings, facts);
    await kits.setJSON(kit.id, kit);
    try {
      await kits.setJSON(urlKey, { id: kit.id, ts: Date.now() });
    } catch {}

    return Response.json({ id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, kit, timings, cached: false }, { headers: JSON_H });
  } catch (e) {
    if (!(e instanceof DeployError)) console.error("deploy-generate:", String(e?.message || e).slice(0, 200));
    return errRes(e);
  }
};

export const config = { path: "/api/deploy/generate", method: ["POST"], timeout: 120 };
