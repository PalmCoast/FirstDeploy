// GET /api/deploy/checkout-status?session_id=cs_...  ->  success payload
// Verifies the Checkout Session server-side with the Stripe secret key and
// returns embed snippet + kit download only when Stripe reports the session
// paid. Also reconciles the kit unlock if the webhook hasn't landed yet
// (same idempotent unlock path), so the success page never shows "unpaid"
// for a completed payment.
import { getStore } from "@netlify/blobs";
import { buildSuccessPayload, parseDeployCheckoutSession, retrieveCheckoutSession, unlockKitForSession } from "./deploy/commerce.mjs";

const JSON_H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };

export default async (req) => {
  try {
    const sessionId = String(new URL(req.url).searchParams.get("session_id") || "");
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId))
      return new Response(JSON.stringify({ ok: false, error: "Missing checkout session.", code: "bad_session" }), { status: 400, headers: JSON_H });
    const env = process.env;
    const secretKey = env.STRIPE_SECRET_KEY || "";
    if (!secretKey) {
      console.error("deploy-checkout-status: STRIPE_SECRET_KEY is not configured");
      return new Response(JSON.stringify({ ok: false, error: "Checkout status is unavailable.", code: "checkout_unavailable" }), { status: 500, headers: JSON_H });
    }
    const { ok, status, body: session } = await retrieveCheckoutSession({ sessionId, secretKey });
    if (!ok) {
      console.error(`deploy-checkout-status: Stripe retrieve failed (${status}) code=${session?.error?.code || "unknown"}`);
      return new Response(JSON.stringify({ ok: false, error: "We couldn't find that checkout session.", code: "session_not_found" }), { status: 404, headers: JSON_H });
    }
    if (session?.metadata?.source !== "deploy-checkout")
      return new Response(JSON.stringify({ ok: false, error: "We couldn't find that checkout session.", code: "session_not_found" }), { status: 404, headers: JSON_H });

    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const info = parseDeployCheckoutSession(session);
    const origin = new URL(req.url).origin;
    let kit = info.kitId ? await kits.get(info.kitId, { type: "json" }).catch(() => null) : null;
    if (info.paymentStatus === "paid") {
      try {
        await unlockKitForSession({ store: kits, session, origin, env });
        if (info.kitId) kit = (await kits.get(info.kitId, { type: "json" }).catch(() => null)) || kit;
      } catch (e) {
        // Kit unlock/email issues are logged; the success payload below is
        // based on Stripe's own paid status, which is authoritative here.
        console.error("deploy-checkout-status: reconcile unlock failed:", String(e?.message || e).slice(0, 160));
      }
    }
    const payload = buildSuccessPayload({ session, kit, origin });
    return new Response(JSON.stringify(payload), { status: payload.ok ? 200 : 404, headers: JSON_H });
  } catch (e) {
    console.error("deploy-checkout-status:", String(e?.message || e).slice(0, 200));
    return new Response(JSON.stringify({ ok: false, error: "Status unavailable right now.", code: "internal" }), { status: 500, headers: JSON_H });
  }
};

export const config = { path: "/api/deploy/checkout-status", method: ["GET"] };
