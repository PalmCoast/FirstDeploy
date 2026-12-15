import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import go from "../functions/go.mjs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const DID = "11111111-2222-3333-4444-555555555555";
const SID = "66666666-7777-8888-9999-000000000000";

// Capture every PostHog batch the handler sends; restore the real fetch afterwards.
async function run(handlerCall) {
  const batches = [];
  const pending = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    batches.push(JSON.parse(init.body));
    return { ok: true, status: 200, json: async () => ({}) };
  };
  const context = {
    geo: { country: { code: "US" } },
    params: {},
    waitUntil: (p) => pending.push(Promise.resolve(p).catch(() => {})),
  };
  try {
    const res = await handlerCall(context);
    await Promise.all(pending);
    return { res, events: batches.flatMap((b) => b.batch) };
  } finally {
    globalThis.fetch = realFetch;
  }
}

const req = (path, ua, ip, extraHeaders = {}) =>
  new Request(`https://firstdeploy.ai${path}`, {
    headers: { "user-agent": ua, "x-forwarded-for": ip, ...extraHeaders },
  });

test("stitched triage click: ph_did/ph_sid land on the server capture, redirect unchanged", async () => {
  const { res, events } = await run((ctx) =>
    go(req(`/go/triage?from=consult-hero&ph_did=${DID}&ph_sid=${SID}`, BROWSER_UA, "203.0.113.10"), ctx));
  assert.equal(res.status, 302);
  assert.match(res.headers.get("location"), /^https:\/\/calendar\.google\.com\/calendar\/appointments\/schedules\//);
  assert.deepEqual(events.map((e) => e.event), ["go_click", "triage_click"]);
  for (const e of events) {
    assert.equal(e.distinct_id, DID);
    assert.equal(e.properties.$session_id, SID);
    assert.equal(e.properties.via, "client_stitched");
    assert.equal(e.properties.id_source, "ph_did_param");
    assert.equal(e.properties.bot, false);
    assert.equal(e.properties.slug, "triage");
  }
});

test("curl with no ids: only go_scanner_hit (scanner_ua), same 302 to the calendar", async () => {
  const { res, events } = await run((ctx) =>
    go(req("/go/triage?from=consult-hero", "curl/8.7.1", "203.0.113.11"), ctx));
  assert.equal(res.status, 302);
  assert.match(res.headers.get("location"), /^https:\/\/calendar\.google\.com\/calendar\/appointments\/schedules\//);
  assert.deepEqual(events.map((e) => e.event), ["go_scanner_hit"]);
  assert.equal(events[0].properties.slug, "triage");
  assert.match(events[0].properties.ua, /curl/);
  assert.equal(events[0].properties.reason, "scanner_ua");
});

test("curl on a buy slug: only go_scanner_hit, and today's 403 bot response is preserved", async () => {
  const { res, events } = await run((ctx) =>
    go(req("/go/start", "curl/8.7.1", "203.0.113.12"), ctx));
  assert.equal(res.status, 403);
  assert.deepEqual(events.map((e) => e.event), ["go_scanner_hit"]);
  assert.equal(events[0].properties.slug, "start");
  assert.equal(events[0].properties.reason, "scanner_ua");
});

test("no ids, browser UA: today's anonymous server_go capture with bot=true is unchanged", async () => {
  const { res, events } = await run((ctx) =>
    go(req("/go/triage?from=consult-hero", BROWSER_UA, "203.0.113.13"), ctx));
  assert.equal(res.status, 302);
  assert.deepEqual(events.map((e) => e.event), ["go_click", "triage_click"]);
  for (const e of events) {
    assert.match(e.distinct_id, /^anon_/);
    assert.equal(e.properties.via, "server_go");
    assert.equal(e.properties.bot, true);
    assert.equal(e.properties.$session_id, undefined);
  }
});

test("slug velocity: 3rd distinct /go slug from one IP within 30s is a scanner hit, response unchanged", async () => {
  const ip = "203.0.113.14";
  const first = await run((ctx) => go(req("/go/triage?from=qa", BROWSER_UA, ip), ctx));
  assert.deepEqual(first.events.map((e) => e.event), ["go_click", "triage_click"]);
  const second = await run((ctx) => go(req("/go/start", BROWSER_UA, ip), ctx));
  assert.equal(second.res.status, 200);
  assert.deepEqual(second.events.map((e) => e.event), ["go_click"]);
  const third = await run((ctx) => go(req("/go/retainer", BROWSER_UA, ip), ctx));
  assert.equal(third.res.status, 200); // interstitial, exactly as today
  assert.deepEqual(third.events.map((e) => e.event), ["go_scanner_hit"]);
  assert.equal(third.events[0].properties.slug, "retainer");
  assert.equal(third.events[0].properties.reason, "slug_velocity");
});

test("stitched sprint direct: ids never reach the Stripe destination URL", async () => {
  const { res, events } = await run((ctx) =>
    go(req(`/go/sprint?utm_source=x&ph_did=${DID}&ph_sid=${SID}`, BROWSER_UA, "203.0.113.15"), ctx));
  assert.equal(res.status, 302);
  const location = res.headers.get("location");
  const dest = new URL(location);
  assert.equal(dest.hostname, "buy.stripe.com");
  assert.equal(dest.searchParams.get("client_reference_id"), "fd_direct_sprint");
  assert.ok(!location.includes(DID) && !location.includes(SID));
  assert.equal(dest.searchParams.get("ph_did"), null);
  assert.equal(dest.searchParams.get("ph_sid"), null);
  assert.deepEqual(events.map((e) => e.event), ["go_click"]);
  assert.equal(events[0].distinct_id, DID);
  assert.equal(events[0].properties.via, "client_stitched");
  assert.equal(events[0].properties.$session_id, SID);
});

test("client: ph.js appends ph_did/ph_sid at click time on /go links only, honoring opt-out", () => {
  const ph = read("site/assets/ph.js");
  assert.match(ph, /posthog\.get_distinct_id/);
  assert.match(ph, /posthog\.get_session_id/);
  assert.match(ph, /searchParams\.set\("ph_did", did\)/);
  assert.match(ph, /searchParams\.set\("ph_sid", ssid\)/);
  assert.match(ph, /has_opted_out_capturing/);
  // The append sits inside the `if (go)` branch of the intent handler, before href mutation.
  const goBranch = ph.slice(ph.indexOf("if (go) {"), ph.indexOf('a.href = u.toString()'));
  assert.match(goBranch, /ph_did/);
  assert.match(goBranch, /ph_sid/);
});

test("triage redirect: ph_did/ph_sid stripped from Location, destination and captures unchanged", async () => {
  const { res, events } = await run((ctx) =>
    go(req(`/go/triage?from=consult-hero&utm_source=qa&ph_did=${DID}&ph_sid=${SID}`, BROWSER_UA, "203.0.113.20"), ctx));
  assert.equal(res.status, 302);
  const location = res.headers.get("location");
  assert.equal(location, "https://calendar.google.com/calendar/appointments/schedules/AcZssZ08PSsZYPUrigPxN1Ax27CJh01QY8fjWo1mGYVhlX5vh0QUTqBzXF4NSNwDyLw487B8fNegD8JV");
  assert.ok(!location.includes("ph_did") && !location.includes("ph_sid") && !location.includes(DID) && !location.includes(SID));
  assert.deepEqual(events.map((e) => e.event), ["go_click", "triage_click"]);
  assert.equal(events[0].distinct_id, DID);
  assert.equal(events[0].properties.via, "client_stitched");
  assert.equal(events[0].properties.$session_id, SID);
});

test("ah-clicktest UA is test-exempt like fd-clicktest: curl checks log no go_scanner_hit", async () => {
  const handler = read("functions/go.mjs");
  assert.match(handler, /var TEST_RE = \/fd-clicktest\|ah-clicktest\/i;/);
  const triage = await run((ctx) => go(req("/go/triage?from=qa", "ah-clicktest/1.0 curl/8.7.1", "203.0.113.21"), ctx));
  assert.equal(triage.res.status, 302);
  assert.deepEqual(triage.events, []);
  const buy = await run((ctx) => go(req("/go/start", "ah-clicktest/1.0 curl/8.7.1", "203.0.113.22"), ctx));
  assert.equal(buy.res.status, 200);
  assert.deepEqual(buy.events, []);
  // fd-clicktest exemption is unchanged.
  const fd = await run((ctx) => go(req("/go/triage?from=qa", "fd-clicktest curl/8.7.1", "203.0.113.23"), ctx));
  assert.equal(fd.res.status, 302);
  assert.deepEqual(fd.events, []);
});

test("server: scanner UA list and event names are the ones specified; Stripe targets untouched", () => {
  const handler = read("functions/go.mjs");
  assert.match(handler, /Lightpanda\|HeadlessChrome\|python-requests\|curl\|Go-http\|node-fetch/);
  assert.match(handler, /go_scanner_hit/);
  assert.match(handler, /client_stitched/);
  assert.match(handler, /"sprint": "https:\/\/buy\.stripe\.com\/6oU14n2Es6CTfTf7ea2ZO1V"/);
  assert.match(handler, /"start": "https:\/\/buy\.stripe\.com\/cNi7sL92QbXdbCZ5622ZO1H"/);
});
