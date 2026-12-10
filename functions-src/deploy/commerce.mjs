// Commerce core for Deploy in 2 Minutes (phase 2): Stripe Checkout session
// building, webhook signature verification, kit unlock/relock, PostHog
// server events, and the AgentMail delivery email. Everything here takes an
// injected Blobs-like store / fetch so handlers stay thin and tests can run
// the whole payment lifecycle with fakes (no network, no secrets).
// Secrets come from env only: STRIPE_SECRET_KEY (existing var),
// STRIPE_WEBHOOK_SECRET, AGENTMAIL_API_KEY. Price IDs are public identifiers
// (safe defaults below) and can be overridden per context for test mode via
// STRIPE_PRICE_DEPLOY_KEEP_SETUP / _KEEP_MONTHLY / _AGENCY.
import { createHmac, timingSafeEqual } from "node:crypto";

export const SITE_ORIGIN = "https://firstdeploy.ai";
export const PH_HOST = "https://us.i.posthog.com";
// Public browser project token (same one ph.js / go.mjs use; send-only).
export const PH_PROJECT_TOKEN = "phc_y9BPZxQLpF7FviUKN6JSBqSUD7fcnwXuXzHzDQ8asLjv";
export const DEFAULT_AGENTMAIL_INBOX = "hivesales@agentmail.to";

export const PLANS = {
  keep_it: {
    label: "Keep It",
    prices: (env = {}) => [
      env.STRIPE_PRICE_DEPLOY_KEEP_SETUP || "price_1UkvzBFJWYd4pYuxQBmPBJJC",
      env.STRIPE_PRICE_DEPLOY_KEEP_MONTHLY || "price_1UkvzBFJWYd4pYuxTxZzutPa",
    ],
  },
  agency: {
    label: "Agency",
    prices: (env = {}) => [env.STRIPE_PRICE_DEPLOY_AGENCY || "price_1UkvzCFJWYd4pYuxFh6PObhw"],
  },
};

export const cleanPlan = (raw) => {
  const p = String(raw || "").trim().toLowerCase();
  if (p === "keep_it" || p === "keepit" || p === "keep") return "keep_it";
  if (p === "agency") return "agency";
  return null;
};

export const isValidKitId = (s) => /^dk_[A-Za-z0-9_-]{4,60}$/.test(String(s || ""));
export const isValidAccountId = (s) => /^agency_[A-Za-z0-9_-]{4,80}$/.test(String(s || ""));
export const newAgencyAccountId = () =>
  `agency_${globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`;

export const cleanUtm = (s, max = 100) =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, "")
    .slice(0, max);

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content"];
export function normalizeUtms(input) {
  const src = input && typeof input === "object" ? (input.utm && typeof input.utm === "object" ? input.utm : input) : {};
  const out = {};
  for (const k of UTM_KEYS) {
    const v = cleanUtm(src[k]);
    if (v) out[k] = v;
  }
  return out;
}

const EMAIL_RE = /^[^\s@<>"',;]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/;
export const cleanEmail = (s) => {
  const e = String(s || "").trim().slice(0, 254);
  return EMAIL_RE.test(e) ? e : "";
};

export const checkoutKey = (sessionId) => `checkout/${sessionId}`;
export const orderKey = (sessionId) => `deploy-order/${sessionId}`;
export const agencyKey = (accountId) => `agency/${accountId}`;
export const subscriptionIndexKey = (subscriptionId) => `subscription/${subscriptionId}`;

export function embedSnippetForKit(kitId) {
  return `<script src="${SITE_ORIGIN}/assets/deploy-widget.js" data-deploy-id="${kitId}" async></script>`;
}

// ---------- Stripe Checkout ----------

export function buildCheckoutSessionParams({ plan, kitId = "", accountId = "", email = "", utm = {}, origin = SITE_ORIGIN, nowSec = Math.floor(Date.now() / 1000), env = {}, phDistinctId = "" }) {
  const base = String(origin || SITE_ORIGIN).replace(/\/$/, "");
  const pairs = [
    ["mode", "subscription"],
    ["success_url", `${base}/deploy/success?session_id={CHECKOUT_SESSION_ID}`],
    ["cancel_url", `${base}/deploy/#plans`],
    ["expires_at", String(nowSec + 24 * 3600 - 60)],
    ["metadata[source]", "deploy-checkout"],
    ["metadata[site]", "firstdeploy.ai"],
    ["metadata[plan]", plan],
    ["subscription_data[metadata][source]", "deploy-checkout"],
    ["subscription_data[metadata][plan]", plan],
  ];
  PLANS[plan].prices(env).forEach((price, i) => {
    pairs.push([`line_items[${i}][price]`, price], [`line_items[${i}][quantity]`, "1"]);
  });
  const ref = plan === "agency" ? accountId : kitId;
  if (ref) pairs.push(["client_reference_id", ref]);
  if (kitId) {
    pairs.push(["metadata[kit_id]", kitId], ["subscription_data[metadata][kit_id]", kitId]);
  }
  if (accountId) {
    pairs.push(["metadata[account_id]", accountId], ["subscription_data[metadata][account_id]", accountId]);
  }
  for (const [k, v] of Object.entries(normalizeUtms(utm))) pairs.push([`metadata[${k}]`, v]);
  const ph = String(phDistinctId || "").trim().slice(0, 200);
  if (ph) {
    pairs.push(["metadata[ph_distinct_id]", ph]);
    pairs.push(["subscription_data[metadata][ph_distinct_id]", ph]);
  }
  const em = cleanEmail(email);
  if (em) pairs.push(["customer_email", em]);
  return pairs;
}

export const encodeFormPairs = (pairs) =>
  pairs.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");

export async function createCheckoutSession({ params, secretKey, fetchImpl = fetch, idempotencyKey = "" }) {
  const res = await fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
    method: "POST",
    headers: {
      authorization: `Bearer ${secretKey}`,
      "content-type": "application/x-www-form-urlencoded",
      ...(idempotencyKey ? { "idempotency-key": idempotencyKey } : {}),
    },
    body: encodeFormPairs(params),
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

export async function retrieveCheckoutSession({ sessionId, secretKey, fetchImpl = fetch }) {
  const res = await fetchImpl(`https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`, {
    method: "GET",
    headers: { authorization: `Bearer ${secretKey}` },
  });
  const body = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, body };
}

// ---------- Stripe webhook signatures ----------

const SIG_TOLERANCE_SEC = 300;
export function verifyStripeSignature(payload, header, secret, nowSec = Math.floor(Date.now() / 1e3)) {
  if (!header || !secret) return false;
  const parts = Object.create(null);
  const v1 = [];
  for (const kv of String(header).split(",")) {
    const i = kv.indexOf("=");
    if (i < 0) continue;
    const k = kv.slice(0, i).trim();
    const v = kv.slice(i + 1).trim();
    if (k === "v1") v1.push(v);
    else parts[k] = v;
  }
  const t = parseInt(parts.t, 10);
  if (!Number.isInteger(t) || Math.abs(nowSec - t) > SIG_TOLERANCE_SEC || !v1.length) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${payload}`, "utf8").digest();
  return v1.some((sig) => {
    const b = Buffer.from(sig, "hex");
    return b.length === expected.length && timingSafeEqual(b, expected);
  });
}

export function signStripePayload(payload, secret, tSec = Math.floor(Date.now() / 1e3)) {
  const sig = createHmac("sha256", secret).update(`${tSec}.${payload}`, "utf8").digest("hex");
  return `t=${tSec},v1=${sig}`;
}

// ---------- session -> order info ----------

export function parseDeployCheckoutSession(session) {
  const md = session?.metadata || {};
  const ref = String(session?.client_reference_id || "");
  const plan = cleanPlan(md.plan);
  const kitId = isValidKitId(md.kit_id) ? md.kit_id : isValidKitId(ref) ? ref : "";
  const accountId = isValidAccountId(md.account_id) ? md.account_id : isValidAccountId(ref) ? ref : "";
  return {
    plan,
    kitId,
    accountId,
    customer: session?.customer || null,
    subscription: typeof session?.subscription === "string" ? session.subscription : session?.subscription?.id || null,
    email: cleanEmail(session?.customer_details?.email || session?.customer_email || ""),
    amountTotal: session?.amount_total ?? null,
    currency: session?.currency || null,
    paymentStatus: session?.payment_status || null,
    sessionId: session?.id || "",
    utm: normalizeUtms(md),
    phDistinctId: String(md.ph_distinct_id || "").trim().slice(0, 200),
  };
}

// ---------- PostHog (server) ----------

export async function capturePostHogEvent({ event, distinctId, properties = {}, fetchImpl = fetch, env = {}, timeoutMs = 2500 }) {
  const apiKey = env.POSTHOG_API_KEY || PH_PROJECT_TOKEN;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${PH_HOST}/batch/`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      signal: ctrl.signal,
      body: JSON.stringify({
        api_key: apiKey,
        batch: [
          {
            event,
            distinct_id: String(distinctId || "anonymous").slice(0, 400),
            properties: { ...properties, $lib: "firstdeploy-server", source: "server" },
            timestamp: new Date().toISOString(),
          },
        ],
      }),
    });
    if (!res.ok) throw new Error(`PostHog capture failed (${res.status})`);
    return true;
  } finally {
    clearTimeout(timer);
  }
}

// ---------- delivery email (AgentMail REST) ----------

const escHtml = (s) =>
  String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function composeDeliveryEmail({ businessName = "", plan, kitId = "", accountId = "", sessionId = "", origin = SITE_ORIGIN }) {
  const name = businessName || "your business";
  const embed = kitId ? embedSnippetForKit(kitId) : "";
  const downloadUrl = kitId ? `${String(origin).replace(/\/$/, "")}/api/deploy/download/${kitId}?session_id=${encodeURIComponent(sessionId)}` : "";
  const successUrl = `${String(origin).replace(/\/$/, "")}/deploy/success?session_id=${encodeURIComponent(sessionId)}`;
  const subject = plan === "agency" ? "Your First Deploy Agency account is active" : `Your AI assistant for ${name} is ready`;
  const lines = [
    `Hi — thanks for choosing First Deploy.`,
    plan === "agency"
      ? `Your Agency account (${accountId}) is active: up to 10 white-label client sites, with no First Deploy branding on your clients' sites.`
      : `Your AI chat assistant for ${name}, built from your website, is now paid and live-ready.`,
  ];
  if (kitId) {
    lines.push(``, `Add this snippet to your site (just before </body>):`, ``, embed, ``);
    lines.push(`Download your full kit: ${downloadUrl}`);
    lines.push(`Or open your success page anytime: ${successUrl}`);
  } else {
    lines.push(``, `Generate a client preview at ${String(origin).replace(/\/$/, "")}/deploy/ — paste the client site URL and you'll get a preview, embed snippet, and kit download for each site.`);
    lines.push(`Your success page: ${successUrl}`);
  }
  lines.push(``, `Questions? Reply to this email.`, ``, `— First Deploy, Palm Coast, FL`);
  const text = lines.join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;color:#0b1736;line-height:1.6">
<p>Hi — thanks for choosing First Deploy.</p>
<p>${escHtml(plan === "agency" ? `Your Agency account (${accountId}) is active: up to 10 white-label client sites, with no First Deploy branding on your clients' sites.` : `Your AI chat assistant for ${escHtml(name)}, built from your website, is now paid and live-ready.`)}</p>
${kitId ? `<p>Add this snippet to your site (just before <code>&lt;/body&gt;</code>):</p><pre style="white-space:pre-wrap;background:#0b1736;color:#f8fafc;padding:12px;border-radius:10px">${escHtml(embed)}</pre><p><a href="${escHtml(downloadUrl)}">Download your full kit</a> · <a href="${escHtml(successUrl)}">Open your success page</a></p>` : `<p>Generate a client preview at <a href="${escHtml(String(origin).replace(/\/$/, "") + "/deploy/")}">${escHtml(String(origin).replace(/\/$/, "") + "/deploy/")}</a> — paste the client site URL and you'll get a preview, embed snippet, and kit download for each site.</p><p><a href="${escHtml(successUrl)}">Open your success page</a></p>`}
<p>Questions? Reply to this email.</p>
<p>— First Deploy, Palm Coast, FL</p>
</div>`;
  return { subject, text, html };
}

export async function sendDeliveryEmail({ to, businessName, plan, kitId, accountId, sessionId, origin, env = {}, fetchImpl = fetch }) {
  const apiKey = env.AGENTMAIL_API_KEY || "";
  if (!apiKey) return { sent: false, configured: false };
  const inbox = env.AGENTMAIL_INBOX_ID || DEFAULT_AGENTMAIL_INBOX;
  const { subject, text, html } = composeDeliveryEmail({ businessName, plan, kitId, accountId, sessionId, origin });
  const res = await fetchImpl(`https://api.agentmail.to/v0/inboxes/${encodeURIComponent(inbox)}/messages/send`, {
    method: "POST",
    headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ to: [to], subject, text, html }),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(`AgentMail send failed (${res.status}): ${detail.slice(0, 160)}`);
  }
  return { sent: true, configured: true };
}

// ---------- unlock / relock ----------

async function storeGet(store, key) {
  try {
    return (await store.get(key, { type: "json" })) || null;
  } catch {
    return null;
  }
}

/**
 * Apply a completed checkout session to the store. Idempotent per session:
 * duplicates return alreadyProcessed without re-emailing or re-capturing.
 * Throws only when the delivery email was configured but failed, so the
 * webhook can return 500 and Stripe retries just the email step.
 */
export async function unlockKitForSession({ store, session, origin = SITE_ORIGIN, env = {}, fetchImpl = fetch, captureImpl, sendEmailImpl }) {
  const info = parseDeployCheckoutSession(session);
  if (!info.plan || session?.metadata?.source !== "deploy-checkout") return { handled: false };
  const paid = info.paymentStatus === "paid";
  const nowIso = new Date().toISOString();
  const existingOrder = await storeGet(store, orderKey(info.sessionId));
  if (existingOrder?.status === "done") {
    return { handled: true, alreadyProcessed: true, paid: true, ...info };
  }

  let kit = null;
  if (paid && info.kitId) {
    kit = await storeGet(store, info.kitId);
    if (kit) {
      kit.paid = true;
      kit.plan = info.plan;
      kit.customer = info.customer;
      kit.subscription = info.subscription;
      kit.checkoutSessionId = info.sessionId;
      kit.paidAt = kit.paidAt || nowIso;
      if (info.accountId) kit.accountId = info.accountId;
      await store.setJSON(info.kitId, kit);
    }
  }
  if (paid && info.accountId) {
    const agency = (await storeGet(store, agencyKey(info.accountId))) || { id: info.accountId, kitIds: [] };
    agency.status = "active";
    agency.plan = info.plan;
    agency.customer = info.customer;
    agency.subscription = info.subscription;
    agency.email = info.email || agency.email || "";
    agency.paidAt = agency.paidAt || nowIso;
    agency.kitIds = [...new Set([...(agency.kitIds || []), ...(info.kitId ? [info.kitId] : [])])];
    await store.setJSON(agencyKey(info.accountId), agency);
  }
  if (paid && info.subscription) {
    await store.setJSON(subscriptionIndexKey(info.subscription), {
      kitId: info.kitId || null,
      accountId: info.accountId || null,
      plan: info.plan,
      customer: info.customer,
      sessionId: info.sessionId,
    });
  }

  const order = {
    ...(existingOrder || {}),
    sessionId: info.sessionId,
    plan: info.plan,
    kitId: info.kitId || null,
    accountId: info.accountId || null,
    customer: info.customer,
    subscription: info.subscription,
    email: info.email || null,
    amountTotal: info.amountTotal,
    currency: info.currency,
    utm: info.utm,
    updatedAt: nowIso,
  };

  if (!paid) {
    order.status = "pending_payment";
    await store.setJSON(orderKey(info.sessionId), order).catch(() => {});
    await store.setJSON(checkoutKey(info.sessionId), { ...order, status: "pending_payment" }).catch(() => {});
    return { handled: true, alreadyProcessed: false, paid: false, ...info };
  }

  order.status = "unlocked";
  if (!order.posthogSent) {
    const capture = captureImpl || ((args) => capturePostHogEvent({ ...args, fetchImpl, env }));
    try {
      await capture({
        event: "paid",
        distinctId: info.phDistinctId || info.customer || info.kitId || info.accountId || info.sessionId,
        properties: {
          page: "/deploy/",
          plan: info.plan,
          kit_id: info.kitId || "",
          account_id: info.accountId || "",
          customer: info.customer || "",
          subscription: info.subscription || "",
          session_id: info.sessionId,
          amount_total: info.amountTotal,
          currency: info.currency,
          business_name: kit?.profile?.name || "",
          ...info.utm,
        },
      });
      order.posthogSent = true;
    } catch (e) {
      console.error("deploy-webhook: PostHog paid capture failed:", String(e?.message || e).slice(0, 160));
    }
  }
  await store.setJSON(orderKey(info.sessionId), order).catch(() => {});

  // Delivery email (best effort, but configured-and-failed retries via 500).
  let emailSent = !!order.emailSent;
  let emailConfigured = !!(env.AGENTMAIL_API_KEY || sendEmailImpl);
  if (!order.emailSent && info.email) {
    const send = sendEmailImpl || ((args) => sendDeliveryEmail({ ...args, fetchImpl, env }));
    try {
      const r = await send({
        to: info.email,
        businessName: kit?.profile?.name || "",
        plan: info.plan,
        kitId: info.kitId,
        accountId: info.accountId,
        sessionId: info.sessionId,
        origin,
      });
      emailSent = !!r?.sent;
      emailConfigured = r?.configured !== false;
      if (emailSent) order.emailSent = true;
    } catch (e) {
      order.emailError = String(e?.message || e).slice(0, 200);
      await store.setJSON(orderKey(info.sessionId), order).catch(() => {});
      throw e;
    }
  }
  order.status = "done";
  order.emailConfigured = emailConfigured;
  await store.setJSON(orderKey(info.sessionId), order);
  await store.setJSON(checkoutKey(info.sessionId), { ...order, status: "paid" }).catch(() => {});
  return { handled: true, alreadyProcessed: false, paid: true, emailSent, ...info };
}

export async function relockForSubscriptionDeleted({ store, subscription }) {
  const sub = subscription || {};
  const md = sub.metadata || {};
  let kitId = isValidKitId(md.kit_id) ? md.kit_id : "";
  let accountId = isValidAccountId(md.account_id) ? md.account_id : "";
  if ((!kitId && !accountId) && sub.id) {
    const idx = await storeGet(store, subscriptionIndexKey(sub.id));
    if (idx) {
      kitId = idx.kitId || "";
      accountId = idx.accountId || "";
    }
  }
  if (!kitId && !accountId) return { handled: false };
  const nowIso = new Date().toISOString();
  if (kitId) {
    const kit = await storeGet(store, kitId);
    if (kit) {
      kit.paid = false;
      kit.subscriptionStatus = "deleted";
      kit.relockedAt = nowIso;
      await store.setJSON(kitId, kit);
    }
  }
  if (accountId) {
    const agency = await storeGet(store, agencyKey(accountId));
    if (agency) {
      agency.status = "canceled";
      agency.relockedAt = nowIso;
      await store.setJSON(agencyKey(accountId), agency);
      // Relock any kits bought under this agency account.
      for (const linkedKitId of agency.kitIds || []) {
        if (!linkedKitId || linkedKitId === kitId) continue;
        const linked = await storeGet(store, linkedKitId);
        if (linked) {
          linked.paid = false;
          linked.subscriptionStatus = "deleted";
          linked.relockedAt = nowIso;
          await store.setJSON(linkedKitId, linked);
        }
      }
    }
  }
  return { handled: true, kitId, accountId };
}

// ---------- success / download payloads ----------

export function buildSuccessPayload({ session, kit = null, origin = SITE_ORIGIN }) {
  if (!session || session.metadata?.source !== "deploy-checkout")
    return { ok: false, httpStatus: 404, error: "We couldn't find that checkout session.", code: "session_not_found" };
  const info = parseDeployCheckoutSession(session);
  if (info.paymentStatus !== "paid")
    return { ok: true, paid: false, status: info.paymentStatus || "unpaid", plan: info.plan, kitId: info.kitId || null, accountId: info.accountId || null };
  const base = String(origin || SITE_ORIGIN).replace(/\/$/, "");
  return {
    ok: true,
    paid: true,
    plan: info.plan,
    kitId: info.kitId || null,
    accountId: info.accountId || null,
    businessName: kit?.profile?.name || "",
    embedSnippet: info.kitId ? embedSnippetForKit(info.kitId) : null,
    downloadUrl: info.kitId ? `${base}/api/deploy/download/${info.kitId}?session_id=${encodeURIComponent(info.sessionId)}` : null,
    previewUrl: info.kitId ? `${base}/deploy/preview/${info.kitId}` : null,
    customer: info.customer,
    subscription: info.subscription,
  };
}
