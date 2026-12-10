// Commerce lifecycle tests for Deploy in 2 Minutes phase 2.
// Fakes only: in-memory Blobs-like store, fake email/capture, fake Stripe
// fetch. No network, no secrets. Signature verification is tested with the
// same HMAC scheme Stripe uses.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import {
  buildCheckoutSessionParams,
  buildSuccessPayload,
  cleanPlan,
  composeDeliveryEmail,
  createCheckoutSession,
  embedSnippetForKit,
  newAgencyAccountId,
  normalizeUtms,
  parseDeployCheckoutSession,
  relockForSubscriptionDeleted,
  sendDeliveryEmail,
  signStripePayload,
  unlockKitForSession,
  verifyStripeSignature,
} from "../functions-src/deploy/commerce.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");

class MemoryStore {
  constructor() {
    this.map = new Map();
  }
  async get(key) {
    const v = this.map.get(key);
    return v === undefined ? null : JSON.parse(JSON.stringify(v));
  }
  async setJSON(key, value) {
    this.map.set(key, JSON.parse(JSON.stringify(value)));
  }
  async set(key, value) {
    this.map.set(key, value);
  }
  async delete(key) {
    this.map.delete(key);
  }
}

const paidKeepSession = (over = {}) => ({
  id: "cs_test_keep_1",
  mode: "subscription",
  payment_status: "paid",
  status: "complete",
  customer: "cus_test_1",
  subscription: "sub_test_1",
  amount_total: 7800,
  currency: "usd",
  client_reference_id: "dk_testkit123",
  customer_details: { email: "owner@example.com" },
  metadata: {
    source: "deploy-checkout",
    site: "firstdeploy.ai",
    plan: "keep_it",
    kit_id: "dk_testkit123",
    utm_source: "google",
    utm_medium: "cpc",
    utm_campaign: "deploy_launch",
  },
  ...over,
});

test("round-10 signature: valid Stripe-style signatures verify, tampering and expiry fail", () => {
  const secret = "whsec_test_round10";
  const payload = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
  const header = signStripePayload(payload, secret, 1_700_000_000);
  assert.equal(verifyStripeSignature(payload, header, secret, 1_700_000_000), true);
  assert.equal(verifyStripeSignature(payload + " ", header, secret, 1_700_000_000), false);
  assert.equal(verifyStripeSignature(payload, header, "whsec_wrong", 1_700_000_000), false);
  assert.equal(verifyStripeSignature(payload, header, secret, 1_700_000_000 + 301), false);
  assert.equal(verifyStripeSignature(payload, "", secret, 1_700_000_000), false);
  assert.equal(verifyStripeSignature(payload, null, secret, 1_700_000_000), false);
  assert.equal(verifyStripeSignature(payload, header, "", 1_700_000_000), false);
});

test("round-10 checkout params: Keep It is subscription mode with setup + monthly line items", () => {
  const params = buildCheckoutSessionParams({
    plan: "keep_it",
    kitId: "dk_testkit123",
    utm: { utm_source: "Google!", utm_medium: "CPC" },
    nowSec: 1_700_000_000,
  });
  const map = new Map(params);
  assert.equal(map.get("mode"), "subscription");
  assert.equal(map.get("line_items[0][price]"), "price_1UkvzBFJWYd4pYuxQBmPBJJC");
  assert.equal(map.get("line_items[1][price]"), "price_1UkvzBFJWYd4pYuxTxZzutPa");
  assert.equal(map.get("line_items[0][quantity]"), "1");
  assert.equal(map.get("client_reference_id"), "dk_testkit123");
  assert.equal(map.get("metadata[kit_id]"), "dk_testkit123");
  assert.equal(map.get("metadata[plan]"), "keep_it");
  assert.equal(map.get("metadata[source]"), "deploy-checkout");
  assert.equal(map.get("metadata[utm_source]"), "google");
  assert.equal(map.get("metadata[utm_medium]"), "cpc");
  assert.equal(map.get("subscription_data[metadata][kit_id]"), "dk_testkit123");
  assert.match(map.get("success_url"), /\/deploy\/success\?session_id=\{CHECKOUT_SESSION_ID\}$/);
  assert.equal(map.get("cancel_url"), "https://firstdeploy.ai/deploy/#plans");
});

test("round-10 checkout params: Agency uses account id as client_reference_id and one line item", () => {
  const accountId = newAgencyAccountId();
  assert.match(accountId, /^agency_[a-f0-9]{20}$/);
  const params = buildCheckoutSessionParams({ plan: "agency", accountId, nowSec: 1_700_000_000 });
  const map = new Map(params);
  assert.equal(map.get("mode"), "subscription");
  assert.equal(map.get("line_items[0][price]"), "price_1UkvzCFJWYd4pYuxFh6PObhw");
  assert.equal(map.has("line_items[1][price]"), false);
  assert.equal(map.get("client_reference_id"), accountId);
  assert.equal(map.get("metadata[account_id]"), accountId);
  assert.equal(map.get("metadata[plan]"), "agency");
  assert.equal(map.has("metadata[kit_id]"), false);
});

test("round-10 checkout params: test-mode price env overrides win over live defaults", () => {
  const params = buildCheckoutSessionParams({
    plan: "keep_it",
    kitId: "dk_testkit123",
    env: { STRIPE_PRICE_DEPLOY_KEEP_MONTHLY: "price_test_monthly" },
  });
  const map = new Map(params);
  assert.equal(map.get("line_items[0][price]"), "price_1UkvzBFJWYd4pYuxQBmPBJJC");
  assert.equal(map.get("line_items[1][price]"), "price_test_monthly");
});

test("round-10 cleanPlan + UTM normalization", () => {
  assert.equal(cleanPlan("Keep It"), null); // space form intentionally not accepted server-side
  assert.equal(cleanPlan("keep_it"), "keep_it");
  assert.equal(cleanPlan("KEEPIT"), "keep_it");
  assert.equal(cleanPlan("agency"), "agency");
  assert.equal(cleanPlan("nope"), null);
  assert.deepEqual(normalizeUtms({ utm: { utm_source: "FB Ads!", utm_campaign: "launch-2026" } }), {
    utm_source: "fbads",
    utm_campaign: "launch-2026",
  });
});

test("round-10 createCheckoutSession posts form-encoded params with bearer auth (fake fetch)", async () => {
  let seen = null;
  const fetchImpl = async (url, init) => {
    seen = { url, init };
    return { ok: true, status: 200, json: async () => ({ id: "cs_test_1", url: "https://checkout.example/pay" }) };
  };
  const out = await createCheckoutSession({
    params: buildCheckoutSessionParams({ plan: "keep_it", kitId: "dk_testkit123" }),
    secretKey: "sk_test_round10",
    fetchImpl,
    idempotencyKey: "deploy-keep_it-abc",
  });
  assert.equal(out.ok, true);
  assert.equal(seen.url, "https://api.stripe.com/v1/checkout/sessions");
  assert.equal(seen.init.headers.authorization, "Bearer sk_test_round10");
  assert.equal(seen.init.headers["idempotency-key"], "deploy-keep_it-abc");
  assert.match(seen.init.body, /metadata%5Bkit_id%5D=dk_testkit123/);
});

test("round-10 parse: metadata wins, client_reference_id is the fallback", () => {
  const info = parseDeployCheckoutSession(paidKeepSession({ metadata: { source: "deploy-checkout", plan: "keep_it" } }));
  assert.equal(info.kitId, "dk_testkit123");
  assert.equal(info.plan, "keep_it");
  assert.equal(info.email, "owner@example.com");
  assert.equal(info.subscription, "sub_test_1");
});

test("round-10 unlock: paid Keep It unlocks kit, writes order+index, emails and captures once", async () => {
  const store = new MemoryStore();
  await store.setJSON("dk_testkit123", { id: "dk_testkit123", profile: { name: "Test Biz" }, paid: false });
  const captures = [];
  const emails = [];
  const args = {
    store,
    session: paidKeepSession(),
    env: { AGENTMAIL_API_KEY: "am_test" },
    captureImpl: async (a) => captures.push(a),
    sendEmailImpl: async (a) => {
      emails.push(a);
      return { sent: true, configured: true };
    },
  };
  const r1 = await unlockKitForSession(args);
  assert.equal(r1.paid, true);
  const kit = await store.get("dk_testkit123");
  assert.equal(kit.paid, true);
  assert.equal(kit.plan, "keep_it");
  assert.equal(kit.customer, "cus_test_1");
  assert.equal(kit.subscription, "sub_test_1");
  const order = await store.get("deploy-order/cs_test_keep_1");
  assert.equal(order.status, "done");
  assert.equal(order.emailSent, true);
  const idx = await store.get("subscription/sub_test_1");
  assert.equal(idx.kitId, "dk_testkit123");
  assert.equal(captures.length, 1);
  assert.equal(captures[0].event, "paid");
  assert.equal(captures[0].distinctId, "cus_test_1");
  assert.equal(captures[0].properties.page, "/deploy/");
  assert.equal(captures[0].properties.plan, "keep_it");
  assert.equal(captures[0].properties.kit_id, "dk_testkit123");
  assert.equal(captures[0].properties.utm_source, "google");
  assert.equal(emails.length, 1);
  assert.equal(emails[0].to, "owner@example.com");
  assert.equal(emails[0].kitId, "dk_testkit123");

  // Idempotent redelivery: no second email, no second capture.
  const r2 = await unlockKitForSession(args);
  assert.equal(r2.alreadyProcessed, true);
  assert.equal(captures.length, 1);
  assert.equal(emails.length, 1);
});

test("round-10 unlock: unpaid session never unlocks and sends nothing", async () => {
  const store = new MemoryStore();
  await store.setJSON("dk_testkit123", { id: "dk_testkit123", profile: { name: "Test Biz" }, paid: false });
  let sent = 0;
  const r = await unlockKitForSession({
    store,
    session: paidKeepSession({ payment_status: "unpaid" }),
    env: { AGENTMAIL_API_KEY: "am_test" },
    captureImpl: async () => {
      throw new Error("must not capture");
    },
    sendEmailImpl: async () => {
      sent += 1;
      return { sent: true };
    },
  });
  assert.equal(r.paid, false);
  assert.equal(sent, 0);
  const kit = await store.get("dk_testkit123");
  assert.equal(kit.paid, false);
  const order = await store.get("deploy-order/cs_test_keep_1");
  assert.equal(order.status, "pending_payment");
});

test("round-10 unlock: configured email failure throws (webhook 500 retry) but kit stays unlocked", async () => {
  const store = new MemoryStore();
  await store.setJSON("dk_testkit123", { id: "dk_testkit123", profile: { name: "Test Biz" }, paid: false });
  await assert.rejects(
    unlockKitForSession({
      store,
      session: paidKeepSession(),
      env: { AGENTMAIL_API_KEY: "am_test" },
      captureImpl: async () => {},
      sendEmailImpl: async () => {
        throw new Error("AgentMail 500");
      },
    }),
    /AgentMail 500/
  );
  const kit = await store.get("dk_testkit123");
  assert.equal(kit.paid, true);
  const order = await store.get("deploy-order/cs_test_keep_1");
  assert.equal(order.status, "unlocked");
});

test("round-10 unlock: Agency activates account record and links kit", async () => {
  const store = new MemoryStore();
  const accountId = newAgencyAccountId();
  await store.setJSON("dk_testkit123", { id: "dk_testkit123", profile: { name: "Client Co" }, paid: false });
  await store.setJSON(`agency/${accountId}`, { id: accountId, kitIds: [], status: "pending" });
  const r = await unlockKitForSession({
    store,
    session: paidKeepSession({
      plan: undefined,
      client_reference_id: accountId,
      subscription: "sub_agency_1",
      metadata: {
        source: "deploy-checkout",
        plan: "agency",
        kit_id: "dk_testkit123",
        account_id: accountId,
      },
    }),
    env: {},
    captureImpl: async () => {},
    sendEmailImpl: async () => ({ sent: false, configured: false }),
  });
  assert.equal(r.paid, true);
  const agency = await store.get(`agency/${accountId}`);
  assert.equal(agency.status, "active");
  assert.deepEqual(agency.kitIds, ["dk_testkit123"]);
  const kit = await store.get("dk_testkit123");
  assert.equal(kit.accountId, accountId);
});

test("round-10 relock: subscription.deleted relocks kit via metadata and via index", async () => {
  const store = new MemoryStore();
  await store.setJSON("dk_testkit123", { id: "dk_testkit123", paid: true, plan: "keep_it" });
  await store.setJSON("subscription/sub_test_1", { kitId: "dk_testkit123", accountId: null, plan: "keep_it" });
  const r1 = await relockForSubscriptionDeleted({
    store,
    subscription: { id: "sub_other", metadata: { source: "deploy-checkout", kit_id: "dk_testkit123" } },
  });
  assert.equal(r1.handled, true);
  let kit = await store.get("dk_testkit123");
  assert.equal(kit.paid, false);
  assert.equal(kit.subscriptionStatus, "deleted");

  await store.setJSON("dk_testkit123", { id: "dk_testkit123", paid: true, plan: "keep_it" });
  const r2 = await relockForSubscriptionDeleted({ store, subscription: { id: "sub_test_1", metadata: {} } });
  assert.equal(r2.handled, true);
  kit = await store.get("dk_testkit123");
  assert.equal(kit.paid, false);
});

test("round-10 relock: Agency cancellation relocks linked client kits", async () => {
  const store = new MemoryStore();
  const accountId = "agency_0123456789abcdef01";
  await store.setJSON(`agency/${accountId}`, { id: accountId, status: "active", kitIds: ["dk_a1111", "dk_b2222"] });
  await store.setJSON("dk_a1111", { id: "dk_a1111", paid: true });
  await store.setJSON("dk_b2222", { id: "dk_b2222", paid: true });
  await relockForSubscriptionDeleted({
    store,
    subscription: { id: "sub_x", metadata: { source: "deploy-checkout", plan: "agency", account_id: accountId } },
  });
  assert.equal((await store.get("dk_a1111")).paid, false);
  assert.equal((await store.get("dk_b2222")).paid, false);
  assert.equal((await store.get(`agency/${accountId}`)).status, "canceled");
});

test("round-10 success payload: unpaid shows preview only; paid reveals embed + download", () => {
  const unpaid = buildSuccessPayload({
    session: paidKeepSession({ payment_status: "unpaid" }),
    kit: { profile: { name: "Test Biz" } },
  });
  assert.equal(unpaid.paid, false);
  assert.equal(unpaid.embedSnippet, undefined);
  assert.equal(unpaid.downloadUrl, undefined);

  const paid = buildSuccessPayload({
    session: paidKeepSession(),
    kit: { profile: { name: "Test Biz" } },
  });
  assert.equal(paid.paid, true);
  assert.match(paid.embedSnippet, /data-deploy-id="dk_testkit123"/);
  assert.match(paid.downloadUrl, /\/api\/deploy\/download\/dk_testkit123\?session_id=cs_test_keep_1$/);

  const alien = buildSuccessPayload({ session: { id: "cs_x", metadata: {} }, kit: null });
  assert.equal(alien.ok, false);
  assert.equal(alien.httpStatus, 404);
});

test("round-10 email: compose includes embed + download; unconfigured send is a no-op", async () => {
  const msg = composeDeliveryEmail({
    businessName: "Test Biz",
    plan: "keep_it",
    kitId: "dk_testkit123",
    sessionId: "cs_test_keep_1",
  });
  assert.match(msg.text, /data-deploy-id="dk_testkit123"/);
  assert.match(msg.text, /\/api\/deploy\/download\/dk_testkit123\?session_id=cs_test_keep_1/);
  assert.match(msg.text, /Palm Coast, FL/);

  let called = false;
  const skipped = await sendDeliveryEmail({
    to: "owner@example.com",
    plan: "keep_it",
    kitId: "dk_testkit123",
    sessionId: "cs_test_keep_1",
    env: {},
    fetchImpl: async () => {
      called = true;
      return { ok: true, json: async () => ({}) };
    },
  });
  assert.equal(skipped.configured, false);
  assert.equal(called, false);

  let seen = null;
  const sent = await sendDeliveryEmail({
    to: "owner@example.com",
    businessName: "Test Biz",
    plan: "keep_it",
    kitId: "dk_testkit123",
    sessionId: "cs_test_keep_1",
    env: { AGENTMAIL_API_KEY: "am_test_round10" },
    fetchImpl: async (url, init) => {
      seen = { url, init };
      return { ok: true, status: 200, json: async () => ({}) };
    },
  });
  assert.equal(sent.sent, true);
  assert.equal(seen.url, "https://api.agentmail.to/v0/inboxes/hivesales%40agentmail.to/messages/send");
  assert.equal(seen.init.headers.authorization, "Bearer am_test_round10");
  const body = JSON.parse(seen.init.body);
  assert.deepEqual(body.to, ["owner@example.com"]);
  assert.match(body.text, /data-deploy-id="dk_testkit123"/);
});

test("round-10 embed snippet shape", () => {
  assert.equal(
    embedSnippetForKit("dk_abc123"),
    '<script src="https://firstdeploy.ai/assets/deploy-widget.js" data-deploy-id="dk_abc123" async></script>'
  );
});

test("round-10 landing page: plans, buy_click, OG card, polling, no forbidden wording", () => {
  const html = read("site/deploy/index.html");
  assert.match(html, /\/api\/deploy\/status\//);
  assert.match(html, /Building your assistant/);
  assert.match(html, /captureBuyClick/);
  assert.match(read("site/assets/deploy-buy.js"), /buy_click/);
  assert.match(html, /data-plan="keep_it"/);
  assert.match(html, /data-plan="agency"/);
  assert.match(html, /\$49/);
  assert.match(html, /\$29\/mo/);
  assert.match(html, /\$199\/mo/);
  assert.match(html, /Up to 10 client sites/);
  assert.match(html, /White-label/);
  assert.match(html, /property="og:image" content="https:\/\/firstdeploy\.ai\/deploy\/og-deploy\.png"/);
  assert.match(html, /name="twitter:card" content="summary_large_image"/);
  assert.match(html, /\/api\/deploy\/checkout/);
  assert.match(html, /Palm Coast, FL/);
  // Daniel's picked branding (round 11): headline, subhead, titles, logo.
  assert.match(html, /<h1>Always open\. Even when you're closed\.<\/h1>/);
  assert.match(html, /Put in your website and get an assistant that answers your customers' questions, day or night\./);
  assert.match(html, /property="og:title" content="Always open\. Even when you're closed\. \| Deploy in 2 Minutes"/);
  assert.match(html, /name="twitter:title" content="Always open\. Even when you're closed\. \| Deploy in 2 Minutes"/);
  assert.match(html, /for="business-url">Your website address</);
  assert.match(html, /src="\/deploy\/logo\.svg"/);
  assert.match(html, /rel="icon" href="\/deploy\/favicon\.svg"/);
  assert.equal(html.includes("Paste your URL"), false, "no URL jargon in headline copy");
  assert.equal(/<h1>[^<]*URL/.test(html), false, "no URL jargon in the H1");
  const lower = html.toLowerCase();
  assert.equal(lower.includes("guarantee"), false, "no guarantee wording");
  assert.equal(lower.includes("money-back"), false, "no money-back wording");
  assert.equal(lower.includes("money back"), false, "no money back wording");
  assert.equal(lower.includes("free trial"), false, "no free-trial wording");
  assert.equal(lower.includes("buy.stripe.com"), false, "no hardcoded Stripe buy links");
  for (const name of ["vagaro", "supersaas", "square", "mindbody", "booksy"]) {
    assert.equal(lower.includes(name), false, `no competitor name: ${name}`);
  }
});

test("round-10 success page + headers: server check, noindex scoped to subpaths", () => {
  const html = read("site/deploy/success/index.html");
  assert.match(html, /\/api\/deploy\/checkout-status/);
  assert.match(html, /session_id/);
  assert.match(html, /noindex/);
  const headers = read("site/_headers");
  assert.match(headers, /\/deploy\/preview\/\*\s+  X-Robots-Tag: noindex/);
  assert.match(headers, /\/deploy\/success\/\*\s+  X-Robots-Tag: noindex/);
  assert.equal(headers.includes("\n/deploy\n"), false, "landing itself is indexable");
  assert.equal(headers.includes("\n/deploy/\n"), false, "landing itself is indexable");
});

test("round-10 webhook handler: deploy events route to unlock/relock, signature enforced", () => {
  const src = read("functions-src/stripe-webhook.mjs");
  assert.match(src, /checkout\.session\.completed/);
  assert.match(src, /checkout\.session\.async_payment_succeeded/);
  assert.match(src, /customer\.subscription\.deleted/);
  assert.match(src, /unlockKitForSession/);
  assert.match(src, /relockForSubscriptionDeleted/);
  assert.match(src, /STRIPE_WEBHOOK_SECRET/);
  // Existing go-deposit behavior must survive in the same handler.
  assert.match(src, /go-deposit/);
  assert.match(src, /deposit-events/);
});

test("round-10 checkout handler: server-side session, existing STRIPE_SECRET_KEY, never logs key", () => {
  const src = read("functions-src/deploy-checkout.mjs");
  assert.match(src, /STRIPE_SECRET_KEY/);
  assert.match(src, /createCheckoutSession/);
  assert.match(src, /client_reference_id|buildCheckoutSessionParams/);
  assert.equal(src.includes("console.log"), false, "no logging of secrets or payloads");
  assert.match(src, /checkout_started/);
  assert.match(src, /ph_id/);
  assert.match(src, /phDistinctId/);
});

test("round-10 identity: ph_distinct_id is stored beside client_reference_id and used for paid", async () => {
  const params = buildCheckoutSessionParams({
    plan: "keep_it",
    kitId: "dk_testkit123",
    phDistinctId: "ph_browser_1",
    utm: { utm_source: "newsletter", utm_medium: "email", utm_campaign: "dec" },
  });
  const map = new Map(params);
  assert.equal(map.get("metadata[ph_distinct_id]"), "ph_browser_1");
  assert.equal(map.get("subscription_data[metadata][ph_distinct_id]"), "ph_browser_1");
  assert.equal(map.get("client_reference_id"), "dk_testkit123");
  const store = new MemoryStore();
  await store.setJSON("dk_testkit123", { id: "dk_testkit123", profile: { name: "Test Biz" }, paid: false });
  const captures = [];
  await unlockKitForSession({
    store,
    session: paidKeepSession({
      metadata: {
        source: "deploy-checkout",
        plan: "keep_it",
        kit_id: "dk_testkit123",
        ph_distinct_id: "ph_browser_1",
        utm_source: "newsletter",
        utm_medium: "email",
        utm_campaign: "dec",
      },
    }),
    captureImpl: async (a) => captures.push(a),
    sendEmailImpl: async () => ({ sent: false, configured: false }),
  });
  assert.equal(captures.length, 1);
  assert.equal(captures[0].distinctId, "ph_browser_1");
  assert.equal(captures[0].properties.page, "/deploy/");
  assert.equal(captures[0].properties.plan, "keep_it");
  assert.equal(captures[0].properties.utm_source, "newsletter");
  assert.equal(captures[0].properties.utm_medium, "email");
  assert.equal(captures[0].properties.utm_campaign, "dec");
});
