// POST /api/stripe/webhook — Stripe webhook endpoint (signature-verified).
// Handles two flows on the same endpoint/secret:
//  1) go-deposit / founding checkout sessions (existing behaviour, unchanged):
//     records deposit events + bookings in the deposit-events store.
//  2) deploy-checkout sessions (Deploy in 2 Minutes): unlocks the kit in
//     Blobs (paid, plan, customer, subscription), fires the server-side
//     PostHog "paid" event, and sends the AgentMail delivery email.
//     customer.subscription.deleted relocks the kit/account.
// Events to subscribe: checkout.session.completed,
// checkout.session.async_payment_succeeded, customer.subscription.deleted
// (plus the deposit flow's checkout.session.completed / .expired).
import { getStore } from "@netlify/blobs";
import { relockForSubscriptionDeleted, unlockKitForSession, verifyStripeSignature } from "./deploy/commerce.mjs";

export const verifySignature = verifyStripeSignature;

export default async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const payload = await req.text();
  if (!verifyStripeSignature(payload, req.headers.get("stripe-signature"), process.env.STRIPE_WEBHOOK_SECRET)) {
    return new Response("Bad signature", { status: 400 });
  }
  let event;
  try {
    event = JSON.parse(payload);
  } catch {
    return new Response("Bad payload", { status: 400 });
  }
  const s = event?.data?.object || {};
  const type = event?.type;

  // --- Existing go-deposit / founding flow (unchanged) ---
  if ((type === "checkout.session.completed" || type === "checkout.session.expired") && (s.metadata?.source === "go-deposit" || s.metadata?.from === "founding" || s.payment_link === "plink_1UX0nfFJWYd4pYuxUyMst3Ph")) {
    const rec = {
      event_id: event.id,
      type,
      session_id: s.id,
      livemode: s.livemode,
      amount_total: s.amount_total,
      currency: s.currency,
      payment_status: s.payment_status,
      customer: s.customer || null,
      email: s.customer_details?.email || null,
      booking_ref: s.metadata?.booking_ref || null,
      client_reference_id: s.client_reference_id || null,
      recovery_url: s.after_expiration?.recovery?.url || null,
      promotions_consent: s.consent?.promotions || null,
      received_at: new Date().toISOString(),
    };
    const kind = type.endsWith("completed") ? "paid" : "expired";
    console.log(`stripe-webhook: deposit ${kind}`, s.id, rec.payment_status, rec.recovery_url ? "recovery_url logged" : "");
    try {
      const store = getStore({ name: "deposit-events", consistency: "strong" });
      await store.setJSON(`${kind}/${rec.received_at.slice(0, 10)}/${s.id}`, rec);
      if (kind === "paid") await store.setJSON(`bookings/${s.id}`, { ...rec, deposit_paid: true });
    } catch (e) {
      console.error("stripe-webhook: blob write failed", String(e).slice(0, 200));
      return new Response("Store failed", { status: 500 });
    }
  }

  // --- Deploy in 2 Minutes unlock ---
  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && s.metadata?.source === "deploy-checkout") {
    try {
      const kits = getStore({ name: "deploy-kits", consistency: "strong" });
      const result = await unlockKitForSession({ store: kits, session: s, origin: new URL(req.url).origin, env: process.env });
      console.log(`stripe-webhook: deploy checkout ${s.id} plan=${result.plan || ""} paid=${result.paid} already=${!!result.alreadyProcessed}`);
      return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "content-type": "application/json" } });
    } catch (e) {
      console.error("stripe-webhook: deploy unlock failed", String(e?.message || e).slice(0, 200));
      return new Response("Unlock failed", { status: 500 });
    }
  }

  // --- Deploy in 2 Minutes relock on cancellation ---
  if (type === "customer.subscription.deleted" && (s.metadata?.source === "deploy-checkout" || s.metadata?.kit_id || s.metadata?.account_id)) {
    try {
      const kits = getStore({ name: "deploy-kits", consistency: "strong" });
      const result = await relockForSubscriptionDeleted({ store: kits, subscription: s });
      console.log(`stripe-webhook: subscription deleted ${s.id} handled=${result.handled}`);
      return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "content-type": "application/json" } });
    } catch (e) {
      console.error("stripe-webhook: relock failed", String(e?.message || e).slice(0, 200));
      return new Response("Relock failed", { status: 500 });
    }
  }

  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "content-type": "application/json" } });
};

export const config = { path: "/api/stripe/webhook", method: ["POST"] };
