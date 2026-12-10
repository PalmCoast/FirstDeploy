// POST /api/deploy/generate  { url, company_website? }
//   -> 200 cached kit | 202 { jobId, status, stage, statusUrl } | errors
// Generation is async (round 9): a cold run exceeds the ~30s sync-function
// gateway limit (504 "Inactivity Timeout"), so the work runs in the
// deploy-generate-background function and the client polls
// GET /api/deploy/status/<jobId>. If the background trigger fails (local dev),
// generation runs inline and the kit is returned synchronously as before.
import { getStore } from "@netlify/blobs";
import {
  CAPS, DeployError, cacheKeyFor, cachedKitUsable, clientIp, jobKey, rateLimit,
  runGeneration, validateBusinessUrl,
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

    // Async job: record pending, hand off to the background function, return 202.
    const jobId = `job_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    const token = crypto.randomUUID();
    const record = { status: "pending", stage: "Reading your site…", url: url.toString(), token, ts: Date.now() };
    await kits.setJSON(jobKey(jobId), record);

    let triggered = false;
    try {
      const bgUrl = new URL("/.netlify/functions/deploy-generate-background", req.url);
      const r = await fetch(bgUrl, {
        method: "POST",
        headers: { "content-type": "application/json", "x-job-token": token },
        body: JSON.stringify({ jobId }),
      });
      triggered = r.ok || r.status === 202;
      if (!triggered) console.error(`deploy-generate: background trigger returned ${r.status} for job ${jobId} — running inline`);
    } catch (e) {
      console.error(`deploy-generate: background trigger failed for job ${jobId} (${String(e?.message || e).slice(0, 120)}) — running inline`);
    }

    if (!triggered) {
      // Local-dev / trigger-failure fallback: run the same pipeline inline and
      // settle the job record so status polling still works.
      try {
        const cfg = xaiConfig();
        const { kit, timings } = await runGeneration({ url, store: kits, llmFn: generateKitWithLlm, llmCfg: cfg, startedAt: t0 });
        await kits.setJSON(jobKey(jobId), { ...record, status: "done", id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, timings, kit, ts: Date.now() }).catch(() => {});
        return Response.json({ id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, kit, timings, cached: false, jobId }, { headers: JSON_H });
      } catch (e) {
        await kits.setJSON(jobKey(jobId), { ...record, status: "error", code: e?.code || "internal", error: e?.message || "Generation failed.", needs: e?.needs, missing: e?.missing, found: e?.found, ts: Date.now() }).catch(() => {});
        if (e instanceof DeployError && e.code === "site_unreadable")
          return new Response(JSON.stringify({ error: e.message, code: e.code, needs: e.needs, missing: e.missing, found: e.found, jobId }), { status: 422, headers: JSON_H });
        throw e;
      }
    }

    return Response.json(
      { jobId, status: "pending", stage: "Reading your site…", statusUrl: `/api/deploy/status/${jobId}` },
      { status: 202, headers: JSON_H }
    );
  } catch (e) {
    if (!(e instanceof DeployError)) console.error("deploy-generate:", String(e?.message || e).slice(0, 200));
    return errRes(e);
  }
};

export const config = { path: "/api/deploy/generate", method: ["POST"], timeout: 60 };
