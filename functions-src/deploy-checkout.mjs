// POST /api/deploy/checkout  { plan, kitId?, email?, utm_*, ph_id? }
//   -> { url, sessionId }  (Stripe-hosted Checkout, subscription mode)
// Keep It: $49 one-time + $29/mo, client_reference_id = kit id.
// Agency: $199/mo, client_reference_id = agency account id (created here).
// The secret key comes from the existing STRIPE_SECRET_KEY env var; price IDs
// default to the live prices and can be overridden per deploy context for
// test mode (STRIPE_PRICE_DEPLOY_*).
import { getStore } from "@netlify/blobs";
import { clientIp, rateLimit } from "./deploy/shared.mjs";
import {
  agencyKey, buildCheckoutSessionParams, capturePostHogEvent, checkoutKey,
  cleanEmail, cleanPlan, createCheckoutSession, isValidAccountId, isValidKitId,
  newAgencyAccountId, normalizeUtms, PH_PROJECT_TOKEN,
} from "./deploy/commerce.mjs";

const JSON_H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };
const err = (status, message, code) => new Response(JSON.stringify({ error: message, code }), { status, headers: JSON_H });

function originOk(req) {
  const origin = req.headers.get("origin");
  if (!origin) return true;
  try {
    const o = new URL(origin);
    const host = new URL(req.url).hostname;
    return o.hostname === host || /(^|\.)firstdeploy\.ai$/i.test(o.hostname) || /\.netlify\.app$/i.test(o.hostname);
  } catch {
    return false;
  }
}

function cookieDistinctId(req) {
  try {
    const m = (req.headers.get("cookie") || "").match(new RegExp(`(?:^|;\\s*)ph_${PH_PROJECT_TOKEN}_posthog=([^;]+)`));
    if (m) return String(JSON.parse(decodeURIComponent(m[1]))?.distinct_id || "").slice(0, 200);
  } catch {}
  return "";
}

export default async (req, context) => {
  try {
    if (req.method !== "POST") return err(405, "Method not allowed.", "method");
    if (!originOk(req)) return err(403, "Cross-origin checkout is not allowed.", "origin");
    const bodyText = await req.text();
    if (bodyText.length > 8192) return err(413, "Request too large.", "body_too_large");
    let body;
    try {
      body = JSON.parse(bodyText || "{}");
    } catch {
      return err(400, "Request body must be JSON.", "bad_json");
    }
    if (body.company_website) return err(403, "Ignored.", "honeypot");

    const env = process.env;
    const secretKey = env.STRIPE_SECRET_KEY || "";
    if (!secretKey) {
      console.error("deploy-checkout: STRIPE_SECRET_KEY is not configured");
      return err(500, "Checkout is not configured yet.", "checkout_unavailable");
    }

    const plan = cleanPlan(body.plan || body.product);
    if (!plan) return err(400, "Choose Keep It or Agency.", "bad_plan");

    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const perHour = Number(env.DEPLOY_RATE_CHECKOUT_PER_HOUR) || 20;
    const rl = await rateLimit(kits, "checkout", clientIp(req, context), perHour, 3600 * 1000).catch(() => ({ ok: true }));
    if (!rl.ok) return err(429, "Too many checkout attempts. Please wait a bit and try again.", "rate_limited");

    let kitId = String(body.kitId || body.kit_id || "");
    if (kitId && !isValidKitId(kitId)) return err(400, "Invalid kit id.", "bad_id");
    if (plan === "keep_it" && !kitId) return err(400, "Generate your preview first, then choose Keep It.", "kit_required");
    if (kitId) {
      const kit = await kits.get(kitId, { type: "json" }).catch(() => null);
      if (!kit) return err(404, "That preview has expired or does not exist.", "kit_not_found");
    }

    const accountId = plan === "agency" ? (isValidAccountId(body.accountId) ? String(body.accountId) : newAgencyAccountId()) : "";
    const email = cleanEmail(body.email || "");
    const utm = normalizeUtms(body);
    const origin = new URL(req.url).origin;

    const phDistinctId =
      String(body.ph_id || body.phId || body.distinct_id || body.distinctId || "").trim().slice(0, 200) || cookieDistinctId(req);
    const params = buildCheckoutSessionParams({ plan, kitId, accountId, email, utm, origin, env, phDistinctId });
    const { ok, status, body: session } = await createCheckoutSession({
      params,
      secretKey,
      idempotencyKey: `deploy-${plan}-${crypto.randomUUID()}`,
    });
    if (!ok) {
      console.error(`deploy-checkout: Stripe session failed (${status}) code=${session?.error?.code || "unknown"}`);
      return err(502, "Checkout couldn't be started. Please try again.", "stripe_error");
    }

    const record = {
      sessionId: session.id,
      plan,
      kitId: kitId || null,
      accountId: accountId || null,
      email: email || null,
      utm,
      status: "pending",
      ts: Date.now(),
    };
    await kits.setJSON(checkoutKey(session.id), record).catch(() => {});
    if (plan === "agency") {
      await kits
        .setJSON(agencyKey(accountId), {
          id: accountId,
          status: "pending",
          plan,
          kitIds: kitId ? [kitId] : [],
          sessionId: session.id,
          email: email || "",
          utm,
          ts: Date.now(),
        })
        .catch(() => {});
    }

    const distinctId = phDistinctId || kitId || accountId || session.id;
    try {
      await capturePostHogEvent({
        event: "checkout_started",
        distinctId,
        env,
        properties: {
          plan,
          kit_id: kitId || "",
          account_id: accountId || "",
          session_id: session.id,
          email_domain: email ? email.split("@")[1] || "" : "",
          page: "/deploy/",
          ...utm,
        },
      });
    } catch (e) {
      console.error("deploy-checkout: PostHog checkout_started failed:", String(e?.message || e).slice(0, 160));
    }

    return Response.json({ url: session.url, sessionId: session.id }, { headers: JSON_H });
  } catch (e) {
    console.error("deploy-checkout:", String(e?.message || e).slice(0, 200));
    return err(500, "Checkout is unavailable right now.", "internal");
  }
};

export const config = { path: "/api/deploy/checkout", method: ["POST"] };
