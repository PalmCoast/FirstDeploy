// GET /api/deploy/download/:kitId?session_id=cs_...  ->  kit JSON download
// Gated server-side: the Stripe session must belong to this kit and be paid.
// The session id acts as the capability token (it is only shown to the buyer
// on the success page and in the delivery email).
import { getStore } from "@netlify/blobs";
import { isValidKitId, parseDeployCheckoutSession, retrieveCheckoutSession, unlockKitForSession } from "./deploy/commerce.mjs";

const JSON_H = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex, nofollow" };

export default async (req, context) => {
  try {
    const kitId = String(context?.params?.kitId || context?.params?.id || new URL(req.url).pathname.split("/").filter(Boolean).pop() || "");
    const sessionId = String(new URL(req.url).searchParams.get("session_id") || "");
    if (!isValidKitId(kitId))
      return new Response(JSON.stringify({ error: "Invalid kit id.", code: "bad_id" }), { status: 400, headers: JSON_H });
    if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId))
      return new Response(JSON.stringify({ error: "A paid checkout session is required to download the kit.", code: "payment_required" }), { status: 403, headers: JSON_H });
    const env = process.env;
    const secretKey = env.STRIPE_SECRET_KEY || "";
    if (!secretKey) {
      console.error("deploy-download: STRIPE_SECRET_KEY is not configured");
      return new Response(JSON.stringify({ error: "Downloads are unavailable.", code: "checkout_unavailable" }), { status: 500, headers: JSON_H });
    }
    const { ok, body: session } = await retrieveCheckoutSession({ sessionId, secretKey });
    if (!ok || session?.metadata?.source !== "deploy-checkout")
      return new Response(JSON.stringify({ error: "We couldn't verify that checkout session.", code: "session_not_found" }), { status: 404, headers: JSON_H });
    const info = parseDeployCheckoutSession(session);
    if (info.kitId !== kitId || info.paymentStatus !== "paid")
      return new Response(JSON.stringify({ error: "This kit unlocks after payment completes.", code: "payment_required" }), { status: 403, headers: JSON_H });

    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    let kit = await kits.get(kitId, { type: "json" }).catch(() => null);
    if (!kit) return new Response(JSON.stringify({ error: "Kit not found.", code: "kit_not_found" }), { status: 404, headers: JSON_H });
    if (kit.paid !== true) {
      try {
        await unlockKitForSession({ store: kits, session, origin: new URL(req.url).origin, env });
        kit = (await kits.get(kitId, { type: "json" }).catch(() => null)) || kit;
      } catch (e) {
        console.error("deploy-download: reconcile unlock failed:", String(e?.message || e).slice(0, 160));
      }
    }
    return new Response(JSON.stringify(kit, null, 2), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="first-deploy-kit-${kitId}.json"`,
        "cache-control": "no-store, max-age=0",
        "x-robots-tag": "noindex, nofollow",
      },
    });
  } catch (e) {
    console.error("deploy-download:", String(e?.message || e).slice(0, 200));
    return new Response(JSON.stringify({ error: "Download unavailable right now.", code: "internal" }), { status: 500, headers: JSON_H });
  }
};

export const config = { path: "/api/deploy/download/:kitId", method: ["GET"] };
