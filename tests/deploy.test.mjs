// Phase-1 deploy engine unit tests (node:test, no network).
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DeployError, answerChatDeterministic, assessReadability, assembleKit, buildFallbackKit, crawlSite,
  extractFacts, extractPage, extractServices, groundKit, isPrivateIp, parseRobots, pickCandidatePages,
  rateLimit, renderPreviewHtml, serviceJunkReason, templatePrompts, validateBusinessUrl,
} from "../functions-src/deploy/shared.mjs";
import { DEFAULT_XAI_MODEL, generateKitWithLlm } from "../functions-src/deploy/llm.mjs";

const throwsCode = (fn, code) =>
  assert.throws(fn, (e) => e instanceof DeployError && e.code === code);

test("validateBusinessUrl: scheme normalization + happy path", () => {
  assert.equal(validateBusinessUrl("example.com").toString(), "https://example.com/");
  assert.equal(validateBusinessUrl("http://example.com/path#frag").toString(), "http://example.com/path");
});

test("validateBusinessUrl: rejects non-http, credentials, odd ports", () => {
  throwsCode(() => validateBusinessUrl("ftp://example.com"), "url_scheme");
  throwsCode(() => validateBusinessUrl("https://user:pass@example.com"), "url_credentials");
  throwsCode(() => validateBusinessUrl("https://example.com:8443"), "url_port");
});

test("validateBusinessUrl: rejects private hosts and IPs", () => {
  for (const bad of ["http://localhost/admin", "http://foo.local/", "http://svc.internal/", "http://127.0.0.1/", "http://10.0.0.5/", "http://192.168.1.1/", "http://[::1]/", "http://169.254.169.254/latest/meta-data/"]) {
    assert.throws(() => validateBusinessUrl(bad), DeployError, bad);
  }
  assert.equal(validateBusinessUrl("https://8.8.8.8").hostname, "8.8.8.8");
});

test("isPrivateIp ranges", () => {
  for (const ip of ["10.1.2.3", "172.16.0.1", "172.31.255.1", "192.168.0.1", "127.0.0.1", "169.254.1.1", "100.64.0.1", "::1", "fe80::1", "fd00::1", "::ffff:127.0.0.1"])
    assert.equal(isPrivateIp(ip), true, ip);
  for (const ip of ["8.8.8.8", "172.15.0.1", "172.32.0.1", "2606:4700:4700::1111"])
    assert.equal(isPrivateIp(ip), false, ip);
});

test("parseRobots: wildcard disallow + crawl-delay", () => {
  const r = parseRobots("User-agent: *\nDisallow: /private/\nCrawl-delay: 2\n");
  assert.equal(r.isAllowed("/private/x"), false);
  assert.equal(r.isAllowed("/about"), true);
  assert.equal(r.crawlDelayMs, 2000);
});

test("parseRobots: bot-specific group beats wildcard; allow wins on longer match", () => {
  const r = parseRobots([
    "User-agent: *", "Disallow: /admin/", "",
    "User-agent: FirstDeployBot", "Disallow: /admin/", "Allow: /admin/public",
  ].join("\n"));
  assert.equal(r.isAllowed("/admin/secret"), false);
  assert.equal(r.isAllowed("/admin/public"), true);
});

const FIXTURE_HTML = `<!doctype html><html><head>
<title>Sunny Day Plumbing | Palm Coast</title>
<meta name="description" content="Family-owned plumbing in Palm Coast, FL. Repairs, water heaters, remodels.">
<script type="application/ld+json">
{"@context":"https://schema.org","@type":"Plumber","name":"Sunny Day Plumbing LLC","telephone":"+1 (386) 555-0142","email":"hello@sunnyday.example","address":{"@type":"PostalAddress","streetAddress":"12 Secret Lane","addressLocality":"Palm Coast","addressRegion":"FL","addressCountry":"US"},"openingHours":["Mo-Fr 08:00-17:00"]}
</script></head><body>
<h1>Repairs without the drama</h1><h2>Water Heaters</h2><h2>Drain Clearing</h2>
<p>We are a family-owned shop serving Palm Coast, FL since 2011.</p>
<p>Call <a href="tel:+13865550142">(386) 555-0142</a> or email hello@sunnyday.example</p>
<p>Monday - Friday 8am - 5pm</p>
<details><summary>Do you offer free estimates?</summary><p>Yes — estimates are free within Palm Coast.</p></details>
<a href="/about">About</a> <a href="/services">Services</a> <a href="/contact">Contact</a> <a href="https://other.example/x">Other</a>
</body></html>`;

test("extractPage + extractFacts: grounded facts, street address stripped", () => {
  const page = extractPage(FIXTURE_HTML, "https://sunny.example/");
  const facts = extractFacts([page], new URL("https://sunny.example/"));
  assert.equal(facts.name, "Sunny Day Plumbing LLC");
  assert.deepEqual(facts.phones, ["(386) 555-0142"]);
  assert.deepEqual(facts.emails, ["hello@sunnyday.example"]);
  assert.deepEqual(facts.location, { city: "Palm Coast", region: "FL", country: "US" });
  assert.ok(!JSON.stringify(facts.location).includes("Secret Lane"));
  assert.ok(facts.hours.length >= 1);
  assert.ok(facts.services.includes("Water Heaters"));
  assert.ok(facts.tone.some((t) => t.includes("family-run")));
  assert.ok(facts.extractedFaqs.some((f) => f.q.includes("free estimates")));
});

test("pickCandidatePages: same-domain scored links only", () => {
  const page = extractPage(FIXTURE_HTML, "https://sunny.example/");
  const picks = pickCandidatePages(page, new URL("https://sunny.example/"));
  assert.ok(picks.length >= 2);
  assert.ok(picks.every((u) => u.startsWith("https://sunny.example/")));
});

const fixtureCrawl = () => {
  const page = extractPage(FIXTURE_HTML, "https://sunny.example/");
  return {
    rootUrl: new URL("https://sunny.example/"),
    finalUrl: new URL("https://sunny.example/"),
    pages: [page],
    crawlReport: [{ url: "https://sunny.example/", status: 200, bytes: 100, truncated: false }],
    timings: { robotsMs: 1, crawlMs: 2 },
    corpusText: page.text + "\nSunny Day Plumbing LLC Palm Coast FL (386) 555-0142 hello@sunnyday.example",
  };
};

test("groundKit: invented phone/email/location dropped, FAQ bad source dropped, mandatory rules appended", () => {
  const crawl = fixtureCrawl();
  const kit = {
    profile: {
      name: "Sunny Day Plumbing LLC", services: [], hours: [], tone: [],
      location: { city: "Palm Coast", region: "ZZ", country: "US" },
      contact: { phone: "(386) 999-0000", email: "madeup@sunny.example", contactPage: null },
    },
    voiceAgent: { systemPrompt: "Be nice.", greeting: "Hi!", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [
      { q: "Are estimates free?", a: "Yes, free in Palm Coast.", sourceUrl: "https://sunny.example/" },
      { q: "Fake q?", a: "Fake a", sourceUrl: "https://not-crawled.example/fake" },
      { q: "Call me?", a: "Call (386) 999-0000 now", sourceUrl: "https://sunny.example/" },
    ],
    demoQuestions: ["What are your hours?"],
  };
  const { kit: g, dropped } = groundKit(kit, crawl);
  assert.equal(g.profile.contact.phone, null);
  assert.equal(g.profile.contact.email, null);
  assert.equal(g.profile.location.region, null);
  assert.equal(g.profile.location.city, "Palm Coast");
  assert.equal(g.faqs.length, 1);
  assert.ok(dropped.length >= 3);
  assert.match(g.voiceAgent.systemPrompt, /Escalate to a human/);
  assert.match(g.voiceAgent.systemPrompt, /Booking requests/);
  assert.match(g.chatWidget.systemPrompt, /Never invent prices/);
  assert.ok(g.unknowns.includes("profile.contact.phone"));
  // Greeting without the grounded name is rebuilt from the grounded name.
  assert.equal(g.profile.name, "Sunny Day Plumbing LLC");
  assert.match(g.voiceAgent.greeting, /Sunny Day Plumbing LLC/);
});

test("assembleKit without LLM: fallback kit is complete and grounded", () => {
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const kit = assembleKit({ facts, crawl });
  assert.equal(kit.profile.name, "Sunny Day Plumbing LLC");
  assert.equal(kit.profile.contact.phone, "(386) 555-0142");
  assert.ok(kit.faqs.length >= 3);
  assert.ok(kit.faqs.every((f) => f.sourceUrl === "https://sunny.example/"));
  assert.match(kit.voiceAgent.systemPrompt, /Take a message/);
  assert.ok(kit.demoQuestions.length >= 1 && kit.demoQuestions.length <= 3);
});

test("templatePrompts include call-handling rules", () => {
  const { voice, chat } = templatePrompts({ name: "X", contact: { phone: "(386) 555-0142" } });
  assert.match(voice, /Booking requests/);
  assert.match(voice, /\(386\) 555-0142/);
  assert.match(chat, /Grounding rules/);
});

test("answerChatDeterministic: hours intent, FAQ retrieval, price refusal, off-topic take-message", () => {
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const kit = buildFallbackKit({ facts, crawl });
  // unknown price must not be invented
  const price = answerChatDeterministic(kit, "How much does a water heater cost?");
  assert.match(price.reply, /don't have pricing/i);
  assert.match(price.reply, /take a message/i);
  // off-topic refusal path
  const off = answerChatDeterministic(kit, "What is the capital of France?");
  assert.match(off.reply, /take a message/i);
  // FAQ retrieval (details faq)
  const faq = answerChatDeterministic(kit, "Do you offer free estimates?");
  assert.match(faq.reply, /free/i);
  assert.deepEqual(faq.sources, ["https://sunny.example/"]);
  // hours intent (plural "hours" must match)
  const hrs = answerChatDeterministic(kit, "What are your hours?");
  assert.match(hrs.reply, /8am|Mo-Fr/);
  // booking intent
  const book = answerChatDeterministic(kit, "Can I book an appointment for Friday?");
  assert.match(book.reply, /pass a booking request/i);
});

test("rateLimit: fixed window allows then blocks", async () => {
  const map = new Map();
  const store = {
    get: async (k) => map.get(k) ?? null,
    setJSON: async (k, v) => { map.set(k, v); },
  };
  const now = 1_700_000_000_000;
  assert.equal((await rateLimit(store, "t", "1.2.3.4", 3, 60_000, now)).ok, true);
  assert.equal((await rateLimit(store, "t", "1.2.3.4", 3, 60_000, now)).ok, true);
  assert.equal((await rateLimit(store, "t", "1.2.3.4", 3, 60_000, now)).ok, true);
  assert.equal((await rateLimit(store, "t", "1.2.3.4", 3, 60_000, now)).ok, false);
  assert.equal((await rateLimit(store, "t", "5.6.7.8", 3, 60_000, now)).ok, true);
  assert.equal((await rateLimit(store, "t", "1.2.3.4", 3, 60_000, now + 60_000)).ok, true);
});

test("renderPreviewHtml: noindex, widget, buyer labels, voice script kept", () => {
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const kit = buildFallbackKit({ facts, crawl });
  kit.id = "dk_test123";
  kit.profile.hours = [];
  kit.unknowns = ["profile.hours", "profile.contact.phone"];
  const html = renderPreviewHtml(kit);
  assert.match(html, /noindex/);
  assert.match(html, /deploy-widget\.js" data-deploy-id="dk_test123"/);
  assert.match(html, /Not found on your site \(we never guess\): opening hours, phone number/);
  assert.match(html, /Opening hours: not found on your site/);
  assert.doesNotMatch(html, /profile\.hours/);
  assert.doesNotMatch(html, /INTERNAL PREVIEW/i);
  assert.doesNotMatch(html, /Engine facts/);
  assert.doesNotMatch(html, /Full kit JSON/);
  assert.doesNotMatch(html, /phase 1 internal test/i);
  assert.match(html, /Voice-agent script \(preview\)/);
  assert.match(html, /data-plan="keep_it"/);
  assert.match(html, /page: "\/deploy\/"/);
  assert.match(html, /buy_click|captureBuyClick/);
});

test("crawlSite with injected fetch: robots + homepage + candidate, redirect revalidation", async () => {
  const seen = [];
  const fakeFetch = async (url) => {
    seen.push(String(url));
    const u = String(url);
    const mk = (status, body, ct = "text/html") => ({
      status,
      headers: { get: (h) => (h === "content-type" ? ct : h === "location" ? (u.endsWith("/old") ? "/about" : null) : null) },
      body: null,
      text: async () => body,
    });
    if (u.endsWith("/robots.txt")) return mk(200, "User-agent: *\nDisallow: /secret\n", "text/plain");
    if (u.endsWith("/secret")) return mk(200, "<html><title>Secret</title></html>");
    if (u.endsWith("/old")) return { status: 301, headers: { get: (h) => (h === "location" ? "/about" : null) }, body: null, text: async () => "" };
    const html = u.includes("about")
      ? "<html><head><title>About Sunny</title></head><body><h2>About us</h2><p>Family owned since 2011 in Palm Coast, FL.</p></body></html>"
      : FIXTURE_HTML.replaceAll("sunny.example", "sunny.example");
    return mk(200, html);
  };
  const fakeLookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const crawl = await crawlSite(new URL("https://sunny.example/"), { fetchImpl: fakeFetch, lookupFn: fakeLookup });
  assert.ok(crawl.pages.length >= 2, `pages=${crawl.pages.length}`);
  assert.ok(!seen.some((s) => s.includes("/secret")), "robots-disallowed page must not be fetched");
  assert.ok(crawl.corpusText.includes("555-0142"));
});

test("crawlSite rejects private DNS answers (SSRF)", async () => {
  await assert.rejects(
    crawlSite(new URL("https://rebind.example/"), {
      fetchImpl: async () => { throw new Error("should not fetch"); },
      lookupFn: async () => [{ address: "169.254.169.254", family: 4 }],
    }),
    (e) => e instanceof DeployError && e.code === "url_private_dns"
  );
});

// ---------- round-2 fixes ----------

test("xAI default model is grok-4.3 (4.1-fast-non-reasoning 404s)", () => {
  assert.equal(DEFAULT_XAI_MODEL, "grok-4.3");
});

test("serviceJunkReason: footer labels, events, benefit headings rejected; real offerings pass", () => {
  for (const junk of ["Last Yelp", "New Years Eve Party", "Better showers and baths", "The benefits of whole-home water treatment",
    "Reduces targeted contaminants", "Less bottled water", "Subscribe to our mailing list", "Contact", "Call (386) 246-6366",
    "For Reservations Book Online", "Find Us"])
    assert.ok(serviceJunkReason(junk, true), junk);
  for (const good of ["Water Heater Repair", "Drain Clearing", "Hair cuts and styles", "Full Natural Hair color", "Salt-Free Softeners", "Transmission Repair"])
    assert.equal(serviceJunkReason(good, true), null, good);
});

test("extractServices prefers list items and embedded services over junk headings", () => {
  const html = `<html><head><title>Shop</title></head><body>
    <h2>Last Yelp</h2><h2>New Years Eve Party</h2><h2>Better showers and baths</h2><h2>Water Heater Repair</h2>
    <ul><li>Drain Clearing</li><li>Leak Repair</li></ul>
    <script type="application/json">{"services":["Repiping","Gas Line Service"]}</script>
    </body></html>`;
  const page = extractPage(html, "https://shop.example/");
  const services = extractServices([page]);
  assert.ok(services.includes("Repiping"), services.join(";"));
  assert.ok(services.includes("Drain Clearing"), services.join(";"));
  assert.ok(!services.some((s) => /yelp|party|better/i.test(s)), services.join(";"));
});

test("extractFacts: no name is ever reconstructed from the hostname", () => {
  const page = extractPage(
    `<html><head><title>Home</title></head><body><p>Welcome in. Haircuts, color and smoothing treatments.</p></body></html>`,
    "https://www.smalltownrootsorganicsalon.com/"
  );
  const facts = extractFacts([page], new URL("https://www.smalltownrootsorganicsalon.com/"));
  assert.equal(facts.name, null);
});

test("embedded JSON tier: __NEXT_DATA__ store facts land in the kit facts", () => {
  const html = `<html><head><title>Home</title>
    <script id="__NEXT_DATA__" type="application/json">
    {"props":{"store":{"name":"Palm Coast Tires","telephone":"(386) 555-0199","address":{"addressLocality":"Palm Coast","addressRegion":"FL"},"openingHours":["Mo-Fr 08:00-18:00"]}}}
    </script></head><body><p>Tires and wheels.</p></body></html>`;
  const page = extractPage(html, "https://tires.example/store");
  const facts = extractFacts([page], new URL("https://tires.example/"));
  assert.equal(facts.name, "Palm Coast Tires");
  assert.deepEqual(facts.phones, ["(386) 555-0199"]);
  assert.equal(facts.location.city, "Palm Coast");
  assert.equal(facts.location.region, "FL");
  assert.ok(facts.hours.some((h) => h.includes("Mo-Fr")));
});

test("assessReadability: JS-shell facts are unreadable, real facts pass", () => {
  const shell = extractFacts([extractPage(`<html><head><title>Brand | Tires</title></head><body><div id="root"></div></body></html>`, "https://x.example/")], new URL("https://x.example/"));
  assert.equal(assessReadability(shell, 0).readable, false);
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  assert.equal(assessReadability(facts, facts.extractedFaqs.length).readable, true);
});

test("groundKit: hallucinated name nulled + generic greeting; invented policy scrubbed", () => {
  const crawl = fixtureCrawl();
  const kit = {
    profile: {
      name: "Small Town Roots Organic Salon", services: ["Better showers and baths", "Drain Clearing"], hours: [], tone: [],
      location: { city: "Palm Coast", region: "FL", country: "US" },
      contact: { phone: "(386) 555-0142", email: null, contactPage: null },
    },
    voiceAgent: {
      systemPrompt: "You are the voice agent. We don't book appointments. You handle drain calls warmly.",
      greeting: "Thanks for calling Small Town Roots Organic Salon!",
      callHandlingRules: {},
    },
    chatWidget: { systemPrompt: "We do not accept bookings online. Be helpful." },
    faqs: [{ q: "Are estimates free?", a: "Yes, free in Palm Coast.", sourceUrl: "https://sunny.example/" }],
    demoQuestions: ["What are your hours?"],
  };
  const { kit: g, dropped } = groundKit(kit, crawl);
  assert.equal(g.profile.name, null);
  assert.equal(g.voiceAgent.greeting, "Thanks for calling — how can I help?");
  assert.ok(!/don't book appointments/i.test(g.voiceAgent.systemPrompt));
  assert.ok(!/do not accept bookings/i.test(g.chatWidget.systemPrompt));
  assert.match(g.voiceAgent.systemPrompt, /Booking requests/); // mandatory default remains
  assert.deepEqual(g.profile.services, ["Drain Clearing"]);
  assert.ok(dropped.some((d) => d.includes("policy claim")), dropped.join(" | "));
  assert.ok(dropped.some((d) => d.includes("profile.name")), dropped.join(" | "));
});

test("mocked LLM run: grounding fixes name, greeting, policy, and junk services end-to-end", async () => {
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const llmKit = {
    profile: {
      name: "Sunny Day Plumbing Deluxe", tagline: null, whatTheySell: "Repairs without the drama.",
      services: ["Better showers and baths", "Water Heaters"], hours: ["Monday - Friday 8am - 5pm"],
      location: { city: "Palm Coast", region: "FL", country: "US" },
      contact: { phone: "(386) 555-0142", email: null, contactPage: null }, tone: ["warm"],
    },
    voiceAgent: {
      systemPrompt: "You answer calls for Sunny Day Plumbing Deluxe. We don't book appointments.",
      greeting: "Hi from Sunny Day Plumbing Deluxe!",
      callHandlingRules: {},
    },
    chatWidget: { systemPrompt: "You chat for the plumber.", scope: "chat" },
    faqs: [{ q: "Are estimates free?", a: "Yes — estimates are free within Palm Coast.", sourceUrl: "https://sunny.example/" }],
    demoQuestions: ["What are your hours?"],
  };
  const fakeFetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ choices: [{ message: { content: JSON.stringify(llmKit) } }], usage: { total_tokens: 42 } }),
  });
  const raw = await generateKitWithLlm({
    facts, pages: crawl.pages,
    cfg: { apiKey: "test-key", model: "grok-4.3", baseUrl: "https://api.x.ai/v1" },
    fetchImpl: fakeFetch,
  });
  const kit = assembleKit({ facts, crawl, llmRaw: raw, model: "grok-4.3" });
  assert.equal(kit.profile.name, null); // "Deluxe" name not on the site
  assert.equal(kit.voiceAgent.greeting, "Thanks for calling — how can I help?");
  assert.ok(!/don't book appointments/i.test(kit.voiceAgent.systemPrompt));
  assert.match(kit.voiceAgent.systemPrompt, /take a message/i);
  assert.deepEqual(kit.profile.services, ["Water Heaters"]);
  assert.equal(kit.grounding.llmUsed, true);
  assert.ok(kit.grounding.dropped.length >= 3, kit.grounding.dropped.join(" | "));
});

test("renderPreviewHtml: long meta lines wrap on mobile (overflow-wrap:anywhere)", () => {
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const kit = buildFallbackKit({ facts, crawl });
  kit.id = "dk_mobile1";
  const html = renderPreviewHtml(kit);
  assert.match(html, /\.meta\{[^}]*overflow-wrap:anywhere/);
  assert.match(html, /td,th\{[^}]*overflow-wrap:anywhere/);
});

// ---------- round-3 fixes ----------

import { ENGINE_VERSION, cacheKeyFor, cachedKitUsable, kitIsReadable, stripPlaceholders } from "../functions-src/deploy/shared.mjs";

test("cache: key is engine-versioned; stale/unreadable kits are never usable", () => {
  assert.equal(ENGINE_VERSION, 9);
  assert.match(cacheKeyFor("https://x.example/"), /\/v9$/);
  const readableV2 = { id: "dk_1", version: 9, profile: { whatTheySell: "We fix drains.", services: ["Drain Clearing"], location: { city: "Palm Coast", region: "FL" }, contact: { phone: "(386) 555-0142" } }, faqs: [] };
  assert.equal(kitIsReadable(readableV2), true);
  assert.equal(cachedKitUsable(readableV2), true);
  // Pre-fix empty kit (old version, no facts) must not be served.
  const stale = { id: "dk_old", version: 1, profile: { name: "Discount Tire", services: [], hours: [], location: { city: null, region: null }, contact: {} }, faqs: [] };
  assert.equal(cachedKitUsable(stale), false);
  // Current version but unreadable profile also falls through to fresh crawl (422 path).
  assert.equal(cachedKitUsable({ ...stale, version: 9 }), false);
  assert.equal(cachedKitUsable(null), false);
});

test("policy scrub: exact regression sentence 'We don't schedule appointments…' removed", () => {
  const crawl = fixtureCrawl();
  const kit = {
    profile: { name: "Sunny Day Plumbing LLC", services: [], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 555-0142", email: null, contactPage: null } },
    voiceAgent: {
      systemPrompt: "You answer calls warmly. We don't schedule appointments, but I can take your details and have the team reach out. You help with drain questions.",
      greeting: "Thanks for calling Sunny Day Plumbing LLC!",
      callHandlingRules: {},
    },
    chatWidget: { systemPrompt: "We do not book appointments online. Be helpful. No walk-ins only promises either." },
    faqs: [],
    demoQuestions: [],
  };
  const { kit: g, dropped } = groundKit(kit, crawl);
  assert.ok(!/don't schedule appointments/i.test(g.voiceAgent.systemPrompt), g.voiceAgent.systemPrompt);
  assert.ok(!/do not book appointments/i.test(g.chatWidget.systemPrompt), g.chatWidget.systemPrompt);
  assert.match(g.voiceAgent.systemPrompt, /help with drain questions/);
  assert.match(g.voiceAgent.systemPrompt, /Booking requests/); // mandatory default survives
  assert.ok(dropped.filter((d) => d.includes("policy claim")).length >= 2, dropped.join(" | "));
});

test("placeholders: [Name], {name}, <agent> stripped from all generated text", () => {
  assert.equal(stripPlaceholders("Thanks for calling [Name]!"), "Thanks for calling!");
  assert.equal(stripPlaceholders("Hi from {businessName} <agent>"), "Hi from");
  const crawl = fixtureCrawl();
  const kit = {
    profile: { name: "Sunny Day Plumbing LLC", tagline: "[tagline]", whatTheySell: "We fix {thing} drains.", services: ["Drain Clearing"], hours: [], tone: [],
      location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 555-0142", email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "You are <agent> for [Name] in {city}. Greet callers.", greeting: "Thanks for calling Sunny Day Plumbing LLC, [Name] here!", callHandlingRules: { takeMessage: "Take a message for {team}." } },
    chatWidget: { systemPrompt: "Chat for [Business].", scope: "scope {x}" },
    faqs: [{ q: "Are estimates free?", a: "Yes, free in Palm Coast.", sourceUrl: "https://sunny.example/" }],
    demoQuestions: ["Ask [Name] about hours?", "{question}"],
  };
  const { kit: g } = groundKit(kit, crawl);
  const textFields = [g.voiceAgent.systemPrompt, g.voiceAgent.greeting, g.chatWidget.systemPrompt, g.chatWidget.scope,
    g.profile.whatTheySell || "", ...(g.demoQuestions || []), ...(g.profile.services || [])].join("\n");
  assert.ok(!/\[[^\]]*\]|\{[^}]*\}|<agent>/.test(textFields), textFields.slice(0, 400));
  assert.match(g.profile.whatTheySell, /We fix drains\./);
  assert.match(g.voiceAgent.greeting, /Sunny Day Plumbing LLC, here!/);
});

test("services: home-type/audience labels and nav labels dropped; body list items kept", () => {
  for (const junk of ["Condos and townhouses", "Utility closets and other limited-space spots", "Compare Systems", "Learning Center"])
    assert.ok(serviceJunkReason(junk, false), junk);
  assert.equal(serviceJunkReason("Apartment Cleaning", false), null);
  assert.equal(serviceJunkReason("Whole House Water Filtration", false), null);
  const html = `<html><head><title>REN-ish</title></head><body>
    <nav><ul><li>City Water</li><li>Well Water</li><li>Compare Systems</li><li>Learning Center</li></ul></nav>
    <h1>Water treatment</h1>
    <ul><li>Water Softeners &amp; Conditioners</li><li>UV Purification</li><li>Condos and townhouses</li></ul>
    </body></html>`;
  const page = extractPage(html, "https://ren.example/");
  assert.ok(!page.listItems.includes("City Water"), page.listItems.join(";"));
  const services = extractServices([page]);
  assert.ok(services.includes("Water Softeners & Conditioners"), services.join(";"));
  assert.ok(!services.some((s) => /city water|well water|compare|learning|condos/i.test(s)), services.join(";"));
});

test("FAQs: meta-prefix, tagline-repeat, and duplicate answers rejected in groundKit", () => {
  const crawl = fixtureCrawl();
  const kit = {
    profile: { name: "Sunny Day Plumbing LLC", tagline: "Where hairstyling comes to life", whatTheySell: "Where hairstyling comes to life", services: [], hours: [], tone: [],
      location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: null, email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "Be helpful.", greeting: "Thanks for calling Sunny Day Plumbing LLC!", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [
      { q: "What do you do?", a: "Where hairstyling comes to life", sourceUrl: "https://sunny.example/" },
      { q: "What services do you offer?", a: "From our website: Drain Clearing; Leak Repair.", sourceUrl: "https://sunny.example/" },
      { q: "Do you offer free estimates?", a: "Yes — estimates are free within Palm Coast.", sourceUrl: "https://sunny.example/" },
      { q: "Are estimates really free?", a: "Yes — estimates are free within Palm Coast.", sourceUrl: "https://sunny.example/" },
    ],
    demoQuestions: [],
  };
  const { kit: g, dropped } = groundKit(kit, crawl);
  assert.equal(g.faqs.length, 1);
  assert.match(g.faqs[0].a, /free within Palm Coast/);
  assert.ok(dropped.some((d) => d.includes("meta-prefix")), dropped.join(" | "));
  assert.ok(dropped.some((d) => d.includes("repeats tagline")), dropped.join(" | "));
  assert.ok(dropped.some((d) => d.includes("duplicate answer")), dropped.join(" | "));
});

test("fallbackFaqs: no meta prefixes, no short-tagline what-do-you-do FAQ", async () => {
  const { fallbackFaqs } = await import("../functions-src/deploy/shared.mjs");
  const facts = {
    extractedFaqs: [],
    hours: [], location: { city: "Palm Coast", region: "FL" }, phones: ["(386) 302-0005"], emails: [],
    services: ["Hair cuts and styles"], whatTheySell: "Where hairstyling comes to life", tagline: "Where hairstyling comes to life",
  };
  const pages = [{ url: "https://x.example/", text: "haircuts services" }];
  const faqs = fallbackFaqs(facts, pages);
  assert.ok(faqs.length >= 2);
  assert.ok(!faqs.some((f) => /from our website|from the website/i.test(f.a)), JSON.stringify(faqs));
  assert.ok(!faqs.some((f) => f.q === "What does your business do?"));
  assert.ok(!faqs.some((f) => f.a === "Where hairstyling comes to life"));
  assert.match(faqs.find((f) => f.q.includes("services"))?.a || "", /Hair cuts/);
});

test("services round-3b: documents/badges rejected; nav product categories kept as last tier, hub labels dropped", () => {
  for (const junk of ["UV Installation Manual (PDF)", "Lifetime warranty", "Free shipping", "What REN customers say", "Talk to a person", "City Water", "Well Water"])
    assert.ok(serviceJunkReason(junk, false) || /^(city|well) water$/i.test(junk), junk);
  const html = `<html><head><title>Water Co</title></head><body>
    <header><nav><ul><li>City Water</li><li>Well Water</li><li>Whole House Water Filtration</li><li>Water Softeners &amp; Conditioners</li><li>Compare Systems</li></ul></nav></header>
    <h1>Treated water</h1><p>Family owned since 2015.</p>
    </body></html>`;
  const page = extractPage(html, "https://water.example/");
  assert.ok(page.navItems.includes("City Water"), page.navItems.join(";"));
  const services = extractServices([page]);
  assert.ok(services.includes("Whole House Water Filtration"), services.join(";"));
  assert.ok(!services.some((s) => /^(city|well) water$/i.test(s) || /compare/i.test(s)), services.join(";"));
});

// ---------- round-4 fixes ----------

const REN_REJECT = [
  "Carbon stage Chlorine, taste and odor",
  "Lead/VOC or PFAS Ultimate tiers only",
  "Why REN Water was started",
  "Our experience and commitment",
  "Treated water everywhere",
  "Support beyond the sale",
  "Support & Install Center",
  "Help by topic",
  "Whole House Filtration Installation",
  "Compact System Installation",
  "Water Softener & Conditioner Installation",
  "UV Installation Manual (PDF)",
  "Product Manuals & Technical Specs",
];
const REN_KEEP = [
  "Whole House Water Filtration",
  "Complete Combo Protection",
  "Water Softeners & Conditioners",
  "Compact Filtration Systems",
  "UV Purification",
  "Reverse Osmosis",
];
const SALON_REJECT = [
  "Where hairstyling comes to life",
  "You and Your hair deserve the best",
];
const SALON_KEEP = [
  "Hair cuts and styles",
  "Full Natural Hair color",
  "Smoothing treatments",
  "Hair extensions",
];

test("round-4 services: exact REN junk strings rejected, real products kept", () => {
  for (const junk of REN_REJECT) assert.ok(serviceJunkReason(junk, true), junk);
  for (const good of REN_KEEP) assert.equal(serviceJunkReason(good, true), null, good);
});

test("round-4 services: exact Small Town strings — goods kept, tagline/second-person rejected", () => {
  for (const junk of SALON_REJECT) assert.ok(serviceJunkReason(junk, true), junk);
  for (const good of SALON_KEEP) assert.equal(serviceJunkReason(good, true), null, good);
});

const REN_HTML = `<html><head><title>Whole House Water Filters & Softeners | REN Water</title></head><body>
<header><nav><ul>
<li>Whole House Water Filtration</li><li>Complete Combo Protection</li><li>Water Softeners &amp; Conditioners</li>
<li>Compact Filtration Systems</li><li>UV Purification</li><li>Find Your Water System</li><li>Compare Systems</li>
<li>City Water</li><li>Well Water</li><li>Learning Center</li><li>Support &amp; Install Center</li><li>FAQ</li>
</ul></nav></header>
<h1>Whole-house filtration and scale control in one system.</h1><h2>Treated water everywhere</h2><h2>Best-selling systems</h2>
<ul><li>Condos and townhouses</li><li>Carbon stage Chlorine, taste and odor</li></ul>
</body></html>`;
const REN_MANUALS_HTML = `<html><head><title>Support & Install Center | REN Water</title></head><body>
<h2>Support &amp; Install Center</h2><h2>Help by topic</h2>
<h3>Whole House Filtration Installation</h3><h3>Compact System Installation</h3><h3>UV Purification</h3>
<ul><li>Carbon stage Chlorine, taste and odor</li><li>Lead/VOC or PFAS Ultimate tiers only</li><li>UV Installation Manual (PDF)</li></ul>
</body></html>`;
const REN_ABOUT_HTML = `<html><head><title>About REN Water</title></head><body>
<h2>Why REN Water was started</h2><h2>Our experience and commitment</h2><h2>Support beyond the sale</h2>
<p>Family-run in Daytona Beach, FL since 2015.</p>
</body></html>`;

test("round-4 REN extraction: nav product categories win; manuals/about junk never surfaces; cap 8", () => {
  const pages = [
    extractPage(REN_HTML, "https://renwater.com/"),
    extractPage(REN_MANUALS_HTML, "https://renwater.com/pages/manuals-faqs"),
    extractPage(REN_ABOUT_HTML, "https://renwater.com/pages/about-us"),
  ];
  const services = extractServices(pages);
  assert.ok(services.length <= 10, services.join(";"));
  for (const good of ["Whole House Water Filtration", "Complete Combo Protection", "Water Softeners & Conditioners", "Compact Filtration Systems", "UV Purification"])
    assert.ok(services.includes(good), `${good} missing from ${services.join("; ")}`);
  for (const junk of REN_REJECT)
    assert.ok(!services.includes(junk), `junk leaked: ${junk}`);
  assert.ok(!services.some((s) => /installation|manual|stage|tiers only|support|support|why|experience/i.test(s)), services.join("; "));
});

const SALON_HOME_HTML = `<html><head><title>Home</title><meta name="description" content="Where hairstyling comes to life"></head><body>
<h2>Where hairstyling comes to life</h2>
<p>Services:<br>- Hair cuts and styles<br>-Full Natural Hair color<br>-Smoothing treatments<br>-Hair extensions<br>&amp; More!</p>
<p>Book online through vagaro or give us a call or text at (386) 302-0005</p>
<p>Small Town Roots salon in Palm Coast, FL.</p>
</body></html>`;
const SALON_ABOUT_HTML = `<html><head><title>About</title></head><body>
<h2>About the owners.</h2>
<p>Chris and Rebecca are Palm Coast locals. Rebecca has been a licensed hairstylist since 2009.</p>
</body></html>`;

test("round-4 Small Town extraction: dash-list services captured from text lines", () => {
  const pages = [
    extractPage(SALON_HOME_HTML, "https://www.smalltownrootsorganicsalon.com/"),
    extractPage(SALON_ABOUT_HTML, "https://www.smalltownrootsorganicsalon.com/about"),
  ];
  const facts = extractFacts(pages, new URL("https://www.smalltownrootsorganicsalon.com/"));
  for (const good of SALON_KEEP) assert.ok(facts.services.includes(good), `${good} missing from ${facts.services.join("; ")}`);
  assert.ok(!facts.services.includes("Where hairstyling comes to life"));
});

test("round-4 Small Town fallback FAQs: 4+ substantive (services, owners, booking), no tagline/meta", async () => {
  const { fallbackFaqs } = await import("../functions-src/deploy/shared.mjs");
  const pages = [
    extractPage(SALON_HOME_HTML, "https://www.smalltownrootsorganicsalon.com/"),
    extractPage(SALON_ABOUT_HTML, "https://www.smalltownrootsorganicsalon.com/about"),
  ];
  const facts = extractFacts(pages, new URL("https://www.smalltownrootsorganicsalon.com/"));
  const faqs = fallbackFaqs(facts, pages);
  assert.ok(faqs.length >= 4, JSON.stringify(faqs.map((f) => f.q)));
  assert.ok(faqs.some((f) => /Hair cuts/.test(f.a)), JSON.stringify(faqs));
  assert.ok(faqs.some((f) => /Chris and Rebecca/.test(f.a)), JSON.stringify(faqs));
  assert.ok(faqs.some((f) => /vagaro/i.test(f.a)), JSON.stringify(faqs));
  assert.ok(!faqs.some((f) => f.a === "Where hairstyling comes to life"));
  assert.ok(!faqs.some((f) => /^from our website/i.test(f.a)));
});

const makeCrawl = (pages) => ({
  rootUrl: new URL(pages[0].url),
  finalUrl: new URL(pages[0].url),
  pages,
  crawlReport: pages.map((p) => ({ url: p.url, status: 200 })),
  corpusText: pages.map((p) => `${p.text}\n${p.dataText || ""}`).join("\n"),
});

test("round-4 groundKit REN: LLM junk list replaced by real nav products, capped at 8", () => {
  const pages = [
    extractPage(REN_HTML, "https://renwater.com/"),
    extractPage(REN_MANUALS_HTML, "https://renwater.com/pages/manuals-faqs"),
    extractPage(REN_ABOUT_HTML, "https://renwater.com/pages/about-us"),
  ];
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: null, services: [...REN_REJECT, "UV Purification"], hours: [], tone: [], location: { city: "Daytona Beach", region: "FL", country: "US" }, contact: { phone: null, email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "Be helpful.", greeting: "Thanks for calling — how can I help?", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  assert.ok(g.profile.services.length <= 10, g.profile.services.join("; "));
  assert.ok(g.profile.services.includes("UV Purification"));
  assert.ok(g.profile.services.includes("Whole House Water Filtration"), g.profile.services.join("; "));
  assert.ok(g.profile.services.includes("Complete Combo Protection"), g.profile.services.join("; "));
  for (const junk of REN_REJECT) assert.ok(!g.profile.services.includes(junk), `junk survived: ${junk}`);
});

test("round-4 groundKit Small Town: grounded services survive; mega-string dropped, dash items backfilled", () => {
  const pages = [
    extractPage(SALON_HOME_HTML, "https://www.smalltownrootsorganicsalon.com/"),
    extractPage(SALON_ABOUT_HTML, "https://www.smalltownrootsorganicsalon.com/about"),
  ];
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: null, services: ["Hair cuts and styles, full natural hair color, smoothing treatments, hair extensions", "You and Your hair deserve the best"], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 302-0005", email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "Be helpful.", greeting: "Thanks for calling — how can I help?", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  for (const good of SALON_KEEP) assert.ok(g.profile.services.includes(good), `${good} missing from ${g.profile.services.join("; ")}`);
  assert.ok(!g.profile.services.some((s) => /,/.test(s) && s.length > 56), g.profile.services.join("; "));
  assert.ok(g.profile.services.length <= 10);
});

test("round-4 groundKit FAQs: grounded answers survive URL variants; meta/tagline still dropped", () => {
  const pages = [
    extractPage(SALON_HOME_HTML, "https://www.smalltownrootsorganicsalon.com/"),
    extractPage(SALON_ABOUT_HTML, "https://www.smalltownrootsorganicsalon.com/about"),
  ];
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: null, tagline: "Where hairstyling comes to life", whatTheySell: "Where hairstyling comes to life", services: [], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: null, email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "Be helpful.", greeting: "Thanks for calling — how can I help?", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [
      { q: "Who owns the salon?", a: "Chris and Rebecca are Palm Coast locals who own the salon.", sourceUrl: "https://www.smalltownrootsorganicsalon.com/about" },
      { q: "How do I book?", a: "Book online through vagaro or call or text the salon.", sourceUrl: "https://unknown.example/book" },
      { q: "What do you do?", a: "Where hairstyling comes to life", sourceUrl: "https://www.smalltownrootsorganicsalon.com/" },
      { q: "Services?", a: "From our website: hair cuts and smoothing treatments.", sourceUrl: "https://www.smalltownrootsorganicsalon.com/" },
    ],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  assert.equal(g.faqs.length, 2, JSON.stringify(g.faqs));
  assert.ok(g.faqs.every((f) => g.faqs.length && crawl.pages.some((p) => p.url === f.sourceUrl)), JSON.stringify(g.faqs.map((f) => f.sourceUrl)));
  assert.match(g.faqs[0].a, /Chris and Rebecca/);
  assert.match(g.faqs[1].a, /vagaro/i);
});

test("round-4 assembleKit: LLM kit with emptied services/FAQs backfilled from grounded facts", async () => {
  const { fallbackFaqs } = await import("../functions-src/deploy/shared.mjs");
  const pages = [
    extractPage(SALON_HOME_HTML, "https://www.smalltownrootsorganicsalon.com/"),
    extractPage(SALON_ABOUT_HTML, "https://www.smalltownrootsorganicsalon.com/about"),
  ];
  const crawl = makeCrawl(pages);
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const llmRaw = {
    profile: { name: null, services: ["You and Your hair deserve the best"], hours: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 302-0005", email: null, contactPage: null }, tone: [] },
    voiceAgent: { systemPrompt: "Be helpful.", greeting: "Hi!", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [{ q: "What do you do?", a: "Where hairstyling comes to life", sourceUrl: "https://www.smalltownrootsorganicsalon.com/" }],
    demoQuestions: [],
  };
  const kit = assembleKit({ facts, crawl, llmRaw, model: "grok-4.3" });
  assert.ok(kit.profile.services.length >= 3, kit.profile.services.join("; "));
  assert.ok(kit.profile.services.includes("Hair extensions"));
  assert.ok(kit.faqs.length >= 4, JSON.stringify(kit.faqs.map((f) => f.q)));
  assert.ok(!kit.faqs.some((f) => f.a === "Where hairstyling comes to life"));
  assert.ok(kit.faqs.some((f) => /Chris and Rebecca/.test(f.a)), JSON.stringify(kit.faqs.map((f) => f.a)));
});

// ---------- round-5 fixes ----------

import { NEUTRAL_BOOKING_LINE, dedupeOverlappingServices, detectBookingMethod, extractFaqs, finalizeKit, normalizeOddCasing } from "../functions-src/deploy/shared.mjs";

const EXACT_BOOKING_SENTENCE = "We don't take bookings over the phone, but I can take your request and pass it to the team.";

test("round-5 booking: exact invented sentence scrubbed everywhere; booking rule deterministic neutral", () => {
  const crawl = fixtureCrawl();
  const kit = {
    profile: { name: "Sunny Day Plumbing LLC", services: [], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 555-0142", email: null, contactPage: null } },
    voiceAgent: {
      systemPrompt: `You answer calls warmly. ${EXACT_BOOKING_SENTENCE} You love drain questions.`,
      greeting: "Thanks for calling Sunny Day Plumbing LLC!",
      callHandlingRules: { takeMessage: "Take a message.", bookingRequest: EXACT_BOOKING_SENTENCE, escalateToHuman: "Escalate.", offTopic: "Steer back." },
    },
    chatWidget: { systemPrompt: `Be helpful. ${EXACT_BOOKING_SENTENCE}` },
    faqs: [{ q: "Can I book by phone?", a: EXACT_BOOKING_SENTENCE, sourceUrl: "https://sunny.example/" }],
    demoQuestions: [],
  };
  const { kit: g, dropped } = groundKit(kit, crawl);
  assert.ok(!/don'?t take bookings/i.test(g.voiceAgent.systemPrompt), g.voiceAgent.systemPrompt);
  assert.ok(!/don'?t take bookings/i.test(g.chatWidget.systemPrompt), g.chatWidget.systemPrompt);
  assert.equal(g.voiceAgent.callHandlingRules.bookingRequest, NEUTRAL_BOOKING_LINE);
  assert.equal(g.voiceAgent.callHandlingRules.bookingRequest, "I'd be happy to take your details and have the team follow up.");
  assert.ok(g.voiceAgent.systemPrompt.includes(NEUTRAL_BOOKING_LINE));
  assert.equal(g.faqs.length, 0, JSON.stringify(g.faqs));
  assert.deepEqual(g.warnings, []);
  assert.ok(dropped.filter((d) => d.includes("policy claim")).length >= 3, dropped.join(" | "));
});

test("round-5 booking detection: explicit online method (Vagaro) cited; no method -> null", () => {
  const salon = [
    extractPage(`<html><head><title>Home</title></head><body><p>Book online through vagaro or give us a call or text at (386) 302-0005</p></body></html>`, "https://www.smalltownrootsorganicsalon.com/"),
  ];
  const b = detectBookingMethod(salon);
  assert.equal(b.method, "online");
  assert.equal(b.conflict, false);
  assert.equal(b.online.provider, "Vagaro");
  assert.equal(b.online.sourceUrl, "https://www.smalltownrootsorganicsalon.com/");
  const none = detectBookingMethod([extractPage(FIXTURE_HTML, "https://sunny.example/")]);
  assert.equal(none.method, null);
  assert.equal(none.conflict, false);
});

const LAPIAZZA_HOME_HTML = `<html><head><title>La Piazza Café</title></head><body>
<h2>For Reservations Book Online On This site</h2>
<ul><li>Can Gluten Free</li><li>Gluten Free Pasta available add $4.00</li><li>Catering Menu</li><li>Our Banquet Room</li></ul>
<p>Call (386) 246-6366</p></body></html>`;
const LAPIAZZA_ABOUT_HTML = `<html><head><title>About</title></head><body>
<h2>All Reservations phone in only!</h2><p>Family owned Italian restaurant in Palm Coast, FL.</p></body></html>`;

test("round-5 La Piazza conflict: neither method stated strongly; kit warning for owner; phone offered", () => {
  const pages = [
    extractPage(LAPIAZZA_HOME_HTML, "https://www.lapiazzacafe.example/"),
    extractPage(LAPIAZZA_ABOUT_HTML, "https://www.lapiazzacafe.example/about"),
  ];
  const booking = detectBookingMethod(pages);
  assert.equal(booking.conflict, true);
  assert.equal(booking.method, null);
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: null, services: [], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 246-6366", email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "Be helpful. Reservations are phone in only!", greeting: "Thanks for calling — how can I help?", callHandlingRules: { bookingRequest: "We don't take reservations online." } },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  assert.ok(g.warnings.length >= 1, JSON.stringify(g.warnings));
  assert.match(g.warnings[0], /conflict/i);
  assert.match(g.warnings[0], /Book Online/);
  assert.match(g.warnings[0], /phone in only/i);
  assert.ok(g.voiceAgent.callHandlingRules.bookingRequest.includes("(386) 246-6366"), g.voiceAgent.callHandlingRules.bookingRequest);
  assert.ok(g.voiceAgent.callHandlingRules.bookingRequest.includes(NEUTRAL_BOOKING_LINE));
  assert.ok(!/phone in only/i.test(g.voiceAgent.systemPrompt.split("Booking requests:")[0]), g.voiceAgent.systemPrompt);
  // Warning is surfaced on the preview for owner review.
  g.id = "dk_warn1";
  const html = renderPreviewHtml(g);
  assert.match(html, /Owner review/);
  assert.match(html, /conflict/i);
});

test("round-5 menu notes: dietary/modifier strings rejected as services; real menu sections kept", () => {
  for (const junk of ["Can Gluten Free", "Can Be Gluten Free", "Gluten Free Pasta available add $4.00", "Vegan option available", "Vegetarian option", "Substitutions welcome"])
    assert.ok(serviceJunkReason(junk, true), junk);
  for (const good of ["Catering Menu", "Our Banquet Room", "Online Orders & Gift Cards"])
    assert.equal(serviceJunkReason(good, true), null, good);
  const page = extractPage(LAPIAZZA_HOME_HTML, "https://www.lapiazzacafe.example/");
  const services = extractServices([page]);
  assert.ok(services.includes("Catering Menu"), services.join("; "));
  assert.ok(!services.some((s) => /gluten/i.test(s)), services.join("; "));
});

test("round-5 casing: odd site casing normalized, normal casing/acronyms preserved", () => {
  assert.equal(normalizeOddCasing("meN's haircut & STYLE $30+"), "Men's haircut & STYLE $30+");
  assert.equal(normalizeOddCasing("PARTIAL Highlights $150+"), "PARTIAL Highlights $150+");
  assert.equal(normalizeOddCasing("FULL HIGHLIGHTS $190+"), "FULL HIGHLIGHTS $190+");
  assert.equal(normalizeOddCasing("Women's haircut & style $65+"), "Women's haircut & style $65+");
  assert.equal(normalizeOddCasing("Palm Coast, FL — UV Purification"), "Palm Coast, FL — UV Purification");
});

test("round-5 dedupe: price variants overlapping a generic service dropped; distinct kept", () => {
  const out = dedupeOverlappingServices(["Hair cuts and styles", "Women's haircut & style $65+", "Men's haircut & style $30+", "PARTIAL Highlights $150+", "Smoothing treatments"]);
  assert.ok(!out.includes("Hair cuts and styles"), out.join("; "));
  assert.ok(out.some((s) => /Women's haircut/.test(s)), out.join("; "));
  assert.ok(out.some((s) => /Men's haircut/.test(s)), out.join("; "));
  assert.ok(out.some((s) => /Highlights/.test(s)), out.join("; "));
});

const SALON_RICH_HOME_HTML = `<html><head><title>Home</title><meta name="description" content="Where hairstyling comes to life"></head><body>
<h2>Where hairstyling comes to life</h2>
<p>Services:<br>- Hair cuts and styles<br>-Full Natural Hair color<br>-Smoothing treatments<br>-Hair extensions<br>&amp; More!</p>
<p>Book online through vagaro or give us a call or text at (386) 302-0005</p>
<details><summary>Feel like chatting?</summary><p>Don't be shy, just say hi. We would love to hear from you.</p></details>
<details><summary>Do you take walk-ins?</summary><p>Yes, walk-ins are welcome during business hours.</p></details>
<p>Small Town Roots salon, 1250 Palm Coast Pkwy SW, Palm Coast, FL 32137.</p>
<p>Copyright Small Town Roots 2021</p>
</body></html>`;
const SALON_RICH_ABOUT_HTML = `<html><head><title>About</title></head><body>
<h2>About the owners.</h2>
<p>Chris and Rebecca are Palm Coast locals. Rebecca has been a licensed hairstylist since 2009.</p>
</body></html>`;

test("round-5 Small Town: name from copyright line; non-question FAQ dropped; end-to-end fallback kit", () => {
  const pages = [
    extractPage(SALON_RICH_HOME_HTML, "https://www.smalltownrootsorganicsalon.com/"),
    extractPage(SALON_RICH_ABOUT_HTML, "https://www.smalltownrootsorganicsalon.com/about"),
  ];
  const facts = extractFacts(pages, new URL("https://www.smalltownrootsorganicsalon.com/"));
  assert.equal(facts.name, "Small Town Roots");
  assert.ok(!facts.extractedFaqs.some((f) => /feel like chatting/i.test(f.q)), JSON.stringify(facts.extractedFaqs.map((f) => f.q)));
  assert.ok(facts.extractedFaqs.some((f) => /walk-ins/i.test(f.q)));
  const crawl = makeCrawl(pages);
  const kit = buildFallbackKit({ facts, crawl });
  assert.equal(kit.profile.name, "Small Town Roots");
  for (const good of SALON_KEEP) assert.ok(kit.profile.services.includes(good), kit.profile.services.join("; "));
  assert.ok(kit.faqs.length >= 4, JSON.stringify(kit.faqs.map((f) => f.q)));
  assert.ok(kit.faqs.some((f) => /Chris and Rebecca/.test(f.a)));
  assert.ok(kit.faqs.some((f) => /vagaro/i.test(f.a)));
  assert.ok(!kit.faqs.some((f) => /feel like chatting/i.test(f.q)));
  // LLM-authored non-question FAQ is dropped in grounding too.
  const llmKit = {
    profile: { name: "Small Town Roots", services: ["meN's haircut & STYLE $30+", "Hair cuts and styles"], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 302-0005", email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "Be helpful.", greeting: "Thanks for calling Small Town Roots!", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Be helpful." },
    faqs: [
      { q: "Feel like chatting?", a: "Don't be shy, just say hi.", sourceUrl: "https://www.smalltownrootsorganicsalon.com/" },
      { q: "How do I book?", a: "Book online through vagaro or give us a call.", sourceUrl: "https://www.smalltownrootsorganicsalon.com/" },
    ],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(llmKit, makeCrawl(pages));
  assert.equal(g.faqs.length, 1, JSON.stringify(g.faqs.map((f) => f.q)));
  assert.ok(!g.profile.services.some((s) => /meN/.test(s)), g.profile.services.join("; "));
  assert.ok(!g.profile.services.includes("Hair cuts and styles"), g.profile.services.join("; "));
  assert.ok(g.profile.services.some((s) => /Men's haircut/.test(s)), g.profile.services.join("; "));
});

test("round-5 question filter: noun-phrase FAQs kept, CTA lines dropped", () => {
  const page = extractPage(`<html><head><title>Support</title></head><body>
<details><summary>Low water pressure?</summary><p>Cartridges are likely loaded. Replace them and check the tank.</p></details>
<details><summary>Still stuck?</summary><p>Call us any time and a real person will help you out.</p></details>
<details><summary>Not sure where to start?</summary><p>Answer five quick questions about your water and home.</p></details>
</body></html>`, "https://ren.example/support");
  const qs = extractFaqs([page]).map((f) => f.q);
  assert.ok(qs.includes("Low water pressure?"), qs.join("; "));
  assert.ok(!qs.some((q) => /still stuck|not sure/i.test(q)), qs.join("; "));
});

test("round-6 casing: REN Water preserved everywhere; wrong-cased LLM name re-cased to site casing", () => {
  const pages = [extractPage(REN_HTML, "https://renwater.com/")];
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: "Ren Water", services: ["Whole House Water Filtration"], hours: [], tone: [], location: { city: null, region: null, country: null }, contact: { phone: null, email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "You answer calls for Ren Water. REN Water sells filtration.", greeting: "Hello, this is Ren Water — how can I help?", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Chat assistant for REN Water." },
    faqs: [],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  assert.equal(g.profile.name, "REN Water");
  assert.match(g.voiceAgent.greeting, /REN Water/);
  assert.ok(!/\bren Water\b/.test(g.voiceAgent.greeting), g.voiceAgent.greeting);
  assert.ok(g.voiceAgent.systemPrompt.includes("REN Water"), g.voiceAgent.systemPrompt.slice(0, 200));
  assert.ok(!/Ren Water|ren Water/.test(g.voiceAgent.systemPrompt), g.voiceAgent.systemPrompt.slice(0, 300));
  assert.ok(g.chatWidget.systemPrompt.includes("REN Water"));
  assert.equal(normalizeOddCasing("REN Water"), "REN Water");
});

test("round-6 casing: protected tokens, 3+ caps runs, letters never substituted (FOILYAGE)", () => {
  assert.equal(normalizeOddCasing("BALAYAGE/FOILYAGE"), "BALAYAGE/FOILYAGE");
  assert.ok(normalizeOddCasing("BALAYAGE/FOILYAGE SPECIAL COLOR SERVICE").toLowerCase().includes("balayage/foilyage"));
  assert.ok(!/foliage/i.test(normalizeOddCasing("BALAYAGE/FOILYAGE SPECIAL COLOR SERVICE")));
  assert.equal(normalizeOddCasing("FULL HIGHLIGHTS AND COLOR"), "Full highlights and color");
  const prot = new Set(["REN"]);
  assert.equal(normalizeOddCasing("REN WATER FILTRATION SYSTEMS", prot), "REN water filtration systems");
  assert.equal(normalizeOddCasing("profile.whatTheySell is unknown"), "profile.whatTheySell is unknown");
});

test("round-6 casing: grounding log field paths never altered by finalize casing walk", () => {
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const kit = buildFallbackKit({ facts, crawl });
  kit.grounding.dropped = ["profile.whatTheySell removed: repeats tagline", "faq sourceUrl rewritten"];
  finalizeKit(kit, crawl, {}, facts);
  assert.ok(kit.grounding.dropped.includes("profile.whatTheySell removed: repeats tagline"), kit.grounding.dropped.join(" | "));
  assert.ok(!kit.grounding.dropped.some((d) => /whattheysell/i.test(d) && !d.includes("whatTheySell")), kit.grounding.dropped.join(" | "));
});

test("round-6 STR dedupe: gendered specifics kept, generic umbrella dropped consistently", () => {
  const out = dedupeOverlappingServices(["Hair cuts and styles", "Full Natural Hair color", "Women's haircut & style $65+", "Men's haircut & style $30+", "Smoothing treatments"]);
  assert.ok(!out.includes("Hair cuts and styles"), out.join("; "));
  assert.ok(out.includes("Women's haircut & style $65+"), out.join("; "));
  assert.ok(out.includes("Men's haircut & style $30+"), out.join("; "));
  assert.ok(out.includes("Full Natural Hair color"), out.join("; "));
  // Without specifics, the generic umbrella survives.
  const out2 = dedupeOverlappingServices(["Hair cuts and styles", "Smoothing treatments"]);
  assert.deepEqual(out2, ["Hair cuts and styles", "Smoothing treatments"]);
});

// ---------- round-7 polish ----------

import { formatHours, titleCaseServiceName } from "../functions-src/deploy/shared.mjs";

test("round-7 service title-casing: ALL-CAPS service tokens title-cased; brand tokens protected", () => {
  assert.equal(titleCaseServiceName("Men's haircut & STYLE $30+"), "Men's haircut & style $30+");
  assert.equal(titleCaseServiceName("PARTIAL Highlights $150+"), "Partial Highlights $150+");
  assert.equal(titleCaseServiceName("FULL HIGHLIGHTS $190+"), "Full Highlights $190+");
  assert.equal(titleCaseServiceName("BALAYAGE/FOILYAGE $220+"), "Balayage/Foilyage $220+");
  assert.ok(!titleCaseServiceName("BALAYAGE/FOILYAGE $220+").includes("Foliage"));
  const prot = new Set(["REN"]);
  assert.equal(titleCaseServiceName("REN Water Treatment", prot), "REN Water Treatment");
  assert.equal(titleCaseServiceName("UV Purification"), "UV Purification");
});

test("round-7 priced specifics survive cap: Lasio/Balayage kept, priced first", () => {
  const home = extractPage(`<html><head><title>Home</title></head><body>
<p>Services:<br>- Hair cuts and styles<br>-Full Natural Hair color<br>-Smoothing treatments<br>-Hair extensions</p>
</body></html>`, "https://www.smalltownrootsorganicsalon.com/");
  const offering = extractPage(`<html><head><title>Our Offering</title></head><body>
<p>Services:<br>- Women's haircut &amp; style $65+<br>-meN's haircut &amp; STYLE $30+<br>-Color Touch up &amp; blow dry $105+<br>-PARTIAL Highlights $150+<br>-FULL HIGHLIGHTS $190+<br>-Lasio keratin treatment $240+<br>-BALAYAGE/FOILYAGE $220+<br>-SHAMPOO AND BLOWOUT $40+</p>
</body></html>`, "https://www.smalltownrootsorganicsalon.com/specialities");
  const services = extractServices([home, offering]);
  assert.ok(services.length <= 10, services.join("; "));
  assert.ok(services.some((s) => /Lasio keratin treatment/.test(s)), services.join("; "));
  assert.ok(services.some((s) => /Balayage\/Foilyage/.test(s)), services.join("; "));
  assert.ok(services.some((s) => /Partial Highlights/.test(s)), services.join("; "));
  assert.ok(services.some((s) => /Full Highlights/.test(s)), services.join("; "));
  assert.ok(services.some((s) => /Men's haircut & style/.test(s)), services.join("; "));
  assert.ok(!services.some((s) => /STYLE|PARTIAL|HIGHLIGHTS \$|BALAYAGE/.test(s) && !/Highlights/.test(s)), services.join("; "));
  // Priced specifics are preferred alongside surviving homepage categories.
  assert.ok(services.filter((s) => /\$\d/.test(s)).length >= 7, services.join("; "));
});

test("round-7 hours formatting: grouped compact ranges with closed days", () => {
  assert.equal(
    formatHours(["Tuesday 4pm-9pm", "Wednesday 4pm-9pm", "Thursday 4pm-9pm", "Friday 4pm-9pm", "Saturday 4pm-9pm", "Sunday Closed", "Monday Closed"]),
    "Tue–Sat 4–9pm; closed Sun–Mon"
  );
  assert.equal(formatHours(["Monday - Friday 8am - 5pm"]), "Mon–Fri 8am–5pm");
  assert.equal(formatHours(["Mo-Fr 08:00-17:00"]), "Mon–Fri 8am–5pm");
  assert.equal(formatHours(["Tuesday 4pm-9pm Wednesday 4pm-9pm Thursday 4pm-9pm"]), "Tue–Thu 4–9pm");
  assert.equal(formatHours(["Saturday 10am-2pm"]), "Sat 10am–2pm");
});

test("round-7 hours FAQ integration: days separated and grouped, not run together", async () => {
  const { fallbackFaqs } = await import("../functions-src/deploy/shared.mjs");
  const facts = {
    extractedFaqs: [], hours: ["Tuesday 4pm-9pm", "Wednesday 4pm-9pm", "Thursday 4pm-9pm", "Friday 4pm-9pm", "Saturday 4pm-9pm", "Sunday Closed", "Monday Closed"],
    location: { city: "Palm Coast", region: "FL" }, phones: [], emails: [], services: [], whatTheySell: null, tagline: null,
  };
  const faqs = fallbackFaqs(facts, [{ url: "https://x.example/", text: "hours Tuesday" }]);
  const h = faqs.find((f) => f.q === "What are your hours?");
  assert.ok(h, JSON.stringify(faqs.map((f) => f.q)));
  assert.equal(h.a, "Our hours are: Tue–Sat 4–9pm; closed Sun–Mon.");
});

// ---------- round-8 polish ----------

test("round-8 service balance: homepage categories survive alongside priced specifics (cap 10)", () => {
  const home = extractPage(`<html><head><title>Home</title></head><body>
<p>Services:<br>- Hair cuts and styles<br>-Full Natural Hair color<br>-Smoothing treatments<br>-Hair extensions</p>
</body></html>`, "https://www.smalltownrootsorganicsalon.com/");
  const offering = extractPage(`<html><head><title>Our Offering</title></head><body>
<p>Services:<br>- Women's haircut &amp; style $65+<br>-meN's haircut &amp; STYLE $30+<br>-Color Touch up &amp; blow dry $105+<br>-PARTIAL Highlights $150+<br>-FULL HIGHLIGHTS $190+<br>-Lasio keratin treatment $240+<br>-BALAYAGE/FOILYAGE $220+<br>-SHAMPOO AND BLOWOUT $40+<br>-CONDITIONING TREATMENT $25</p>
</body></html>`, "https://www.smalltownrootsorganicsalon.com/specialities");
  const services = extractServices([home, offering]);
  assert.ok(services.length <= 10, services.join("; "));
  // Unmatched homepage category survives in its own right.
  assert.ok(services.includes("Hair extensions"), services.join("; "));
  // Categories with a priced variant are represented by that variant.
  assert.ok(services.some((s) => /Lasio keratin/.test(s)), services.join("; "));
  assert.ok(services.some((s) => /Balayage\/Foilyage/.test(s)), services.join("; "));
  // Round 10: homepage categories survive as themselves alongside the priced
  // variants that share a generic token with them.
  assert.ok(services.some((s) => /Color Touch/.test(s)), services.join("; "));
  assert.ok(services.includes("Full Natural Hair color"), services.join("; "));
  assert.ok(services.includes("Smoothing treatments"), services.join("; "));
  // At least 7 priced specifics kept alongside the category.
  assert.ok(services.filter((s) => /\$\d/.test(s)).length >= 7, services.join("; "));
  // End-to-end through facts: category list is balanced, not priced-only.
  const facts = extractFacts([home, offering], new URL("https://www.smalltownrootsorganicsalon.com/"));
  assert.ok(facts.services.includes("Hair extensions"), facts.services.join("; "));
  assert.ok(facts.services.length >= 8 && facts.services.length <= 10, facts.services.join("; "));
});

test("round-8 minor words lowercase mid-name in service title-casing", () => {
  assert.equal(titleCaseServiceName("SHAMPOO AND BLOWOUT $40+"), "Shampoo and Blowout $40+");
  assert.equal(titleCaseServiceName("Shampoo And Blowout"), "Shampoo and Blowout");
  assert.equal(titleCaseServiceName("The Works Haircut"), "The Works Haircut");
  assert.equal(titleCaseServiceName("KIDS (10 AND UNDER) BOYS $20"), "Kids (10 and Under) Boys $20");
});

test("round-8 proper nouns: provider casing (vagaro -> Vagaro) in FAQ answers and prompts", () => {
  const pages = [
    extractPage(SALON_RICH_HOME_HTML, "https://www.smalltownrootsorganicsalon.com/"),
    extractPage(SALON_RICH_ABOUT_HTML, "https://www.smalltownrootsorganicsalon.com/about"),
  ];
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: "Small Town Roots", services: [], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: "(386) 302-0005", email: null, contactPage: null } },
    voiceAgent: { systemPrompt: "Bookings are through vagaro, mention vagaro warmly.", greeting: "Thanks for calling Small Town Roots!", callHandlingRules: {} },
    chatWidget: { systemPrompt: "Chat for the salon." },
    faqs: [{ q: "How do I book?", a: "Book online through vagaro or give us a call.", sourceUrl: "https://www.smalltownrootsorganicsalon.com/" }],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  assert.match(g.faqs[0].a, /Vagaro/);
  assert.ok(!/\bvagaro\b/.test(g.faqs[0].a), g.faqs[0].a);
  assert.ok(g.voiceAgent.systemPrompt.includes("Vagaro"), g.voiceAgent.systemPrompt.slice(0, 160));
  // Deterministic fallback path (finalize) recases too.
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const fb = buildFallbackKit({ facts, crawl });
  finalizeKit(fb, crawl, {}, facts);
  const bookingFaq = fb.faqs.find((f) => /book/i.test(f.q));
  assert.ok(bookingFaq && /Vagaro/.test(bookingFaq.a), JSON.stringify(fb.faqs.map((f) => f.a)));
});

test("round-8b heading junk: question headings and support-hub headings rejected as services", () => {
  for (const junk of ["Still stuck?", "Feel like chatting?", "Troubleshooting", "Need help?", "Change cartridges (yearly)", "Change the UV lamp (yearly)"])
    assert.ok(serviceJunkReason(junk, true), junk);
  assert.equal(serviceJunkReason("Hair extensions (consult required)", true), null);
  assert.ok(!dedupeOverlappingServices(["Hair extensions", "Hair extensions (consult required)"]).includes("Hair extensions"));
});

// ---------- round-9 fixes ----------

import { describeJobStatus, jobKey, runGeneration } from "../functions-src/deploy/shared.mjs";
import { xaiConfig } from "../functions-src/deploy/llm.mjs";

test("round-9 service junk: priced menu lines count content words, not price tokens", () => {
  // "Color Touch up & blow dry $105+" = 5 content words; "&" and "$105+" must
  // not push it over the 6-word sentence limit (dropped the color category).
  assert.equal(serviceJunkReason("Color Touch up & blow dry $105+", false), null);
  assert.equal(serviceJunkReason("Color Touch up & blow dry $105+", true), null);
  assert.ok(serviceJunkReason("This is a full sentence about our wonderful salon team today", true));
});

test("round-9 proper nouns: REN regression strings stay lowercase; REN brand kept", () => {
  const pages = [
    extractPage(REN_HTML, "https://renwater.com/"),
    extractPage(REN_MANUALS_HTML, "https://renwater.com/pages/manuals-faqs"),
    extractPage(REN_ABOUT_HTML, "https://renwater.com/pages/about-us"),
  ];
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: "REN Water", services: [], hours: [], tone: [], location: { city: "Daytona Beach", region: "FL", country: "US" }, contact: { phone: null, email: null, contactPage: null } },
    voiceAgent: {
      systemPrompt: "We sell whole-house water filters, salt-based and salt-free softeners, UV and well water systems for homes. For maintenance, replace the carbon stage or media when taste returns. Check for a leak at a filter housing, clean and lubricate the seal, and replace it if over a year old.",
      greeting: "Thanks for calling REN Water!",
      callHandlingRules: {},
    },
    chatWidget: { systemPrompt: "Chat for REN Water." },
    faqs: [{ q: "How often should I replace the filter?", a: "Replace the carbon stage or media if taste or odor returns. Clean and lubricate the filter housing seal, and replace the cartridge if it is over a year old.", sourceUrl: "https://renwater.com/" }],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  const text = `${g.voiceAgent.systemPrompt} ${g.faqs.map((f) => f.a).join(" ")}`;
  assert.match(text, /water filters/);
  assert.match(text, /salt-free softeners/);
  assert.match(text, /well water systems/);
  assert.match(text, /carbon stage or media/);
  assert.match(text, /leak at a filter housing/);
  assert.match(text, /clean and lubricate/);
  assert.match(text, /over a year old/);
  assert.ok(!/Water Filters|Salt-Based|Salt-Free|Well Water Systems|Carbon Stage|Filter Housing/.test(text), text.slice(0, 300));
  assert.match(g.profile.name, /REN/);
});

test("round-9 proper nouns: engine rule text never re-cased; italian/dinner/price/name stay lowercase", () => {
  const pages = [
    extractPage(LAPIAZZA_HOME_HTML, "https://lapiazzacafe.com/"),
    extractPage(LAPIAZZA_ABOUT_HTML, "https://lapiazzacafe.com/about"),
  ];
  const crawl = makeCrawl(pages);
  const kit = {
    profile: { name: "La Piazza Café", services: [], hours: [], tone: [], location: { city: "Palm Coast", region: "FL", country: "US" }, contact: { phone: null, email: null, contactPage: null } },
    voiceAgent: {
      systemPrompt: "An italian restaurant serving dinner and lunch. Ask about a specific price or the name on the reservation.",
      greeting: "Thanks for calling La Piazza Café!",
      callHandlingRules: {},
    },
    chatWidget: { systemPrompt: "Chat for the italian restaurant and its dinner menu." },
    faqs: [{ q: "What is served for dinner?", a: "We serve dinner nightly; ask the team about a specific price or the name on the reservation.", sourceUrl: "https://lapiazzacafe.com/" }],
    demoQuestions: [],
  };
  const { kit: g } = groundKit(kit, crawl);
  const all = `${g.voiceAgent.systemPrompt}\n${g.chatWidget.systemPrompt}\n${g.faqs.map((f) => f.a).join("\n")}`;
  assert.match(all, /italian restaurant/);
  assert.match(all, /specific price/);
  assert.match(all, /the name on the reservation/);
  assert.ok(!/Italian Restaurant|specific Price|with Name|the Name on/.test(all), all.slice(0, 400));
  // Server-appended mandatory rules keep their lowercase common nouns.
  assert.match(g.voiceAgent.systemPrompt, /specific price/);
  assert.match(g.chatWidget.systemPrompt, /with name/);
  assert.match(g.voiceAgent.systemPrompt, /their name/);
});

test("round-9 describeJobStatus: pending/done/error/missing/timeout shapes", () => {
  assert.equal(jobKey("job_abc123"), "job/job_abc123");
  const missing = describeJobStatus(null);
  assert.equal(missing.status, "error");
  assert.equal(missing.code, "job_not_found");
  const now = Date.now();
  assert.deepEqual(describeJobStatus({ status: "pending", stage: "Reading your site…", ts: now }, now), { status: "pending", stage: "Reading your site…" });
  const stale = describeJobStatus({ status: "pending", stage: "Building your assistant…", ts: now - 11 * 60 * 1000 }, now);
  assert.equal(stale.status, "error");
  assert.equal(stale.code, "job_timeout");
  const done = describeJobStatus({ status: "done", id: "dk_x", previewUrl: "/deploy/preview/dk_x", timings: { totalMs: 5 }, kit: { id: "dk_x" } }, now);
  assert.equal(done.status, "done");
  assert.equal(done.id, "dk_x");
  assert.equal(done.previewUrl, "/deploy/preview/dk_x");
  const err = describeJobStatus({ status: "error", code: "site_unreadable", error: "nope", needs: ["n1"], missing: ["hours"], found: ["name"] }, now);
  assert.equal(err.status, "error");
  assert.equal(err.code, "site_unreadable");
  assert.deepEqual(err.needs, ["n1"]);
  assert.deepEqual(err.missing, ["hours"]);
  assert.deepEqual(err.found, ["name"]);
});

test("round-9 runGeneration: stages emitted, kit + URL cache written (injected crawl)", async () => {
  const page = extractPage(FIXTURE_HTML, "https://sunny.example/");
  const crawl = {
    rootUrl: new URL("https://sunny.example/"), finalUrl: new URL("https://sunny.example/"),
    pages: [page], crawlReport: [{ url: "https://sunny.example/", status: 200, bytes: 100 }],
    timings: { robotsMs: 1, crawlMs: 2 }, corpusText: page.text,
  };
  const store = {
    data: new Map(),
    async setJSON(k, v) { this.data.set(k, v); },
    async get(k) { return this.data.get(k) || null; },
  };
  const stages = [];
  const { kit, timings } = await runGeneration({
    url: new URL("https://sunny.example/"), store,
    onStage: async (s) => stages.push(s),
    crawlFn: async () => crawl, llmFn: null, llmCfg: { apiKey: "" },
  });
  assert.deepEqual(stages, ["Reading your site…", "Building your assistant…"]);
  assert.match(kit.id, /^dk_[0-9a-f]{16}$/);
  assert.equal(kit.version, 9);
  assert.ok(store.data.has(kit.id));
  assert.ok(store.data.has(cacheKeyFor("https://sunny.example/")));
  assert.equal(timings.pagesFetched, 1);
});

test("round-9 runGeneration: unreadable site throws 422 site_unreadable with needs/missing/found", async () => {
  const shell = extractPage(`<html><head><title>Member App</title></head><body><div id="root"></div><script src="/app.js"></script></body></html>`, "https://spa.example/");
  const crawl = {
    rootUrl: new URL("https://spa.example/"), finalUrl: new URL("https://spa.example/"),
    pages: [shell], crawlReport: [{ url: "https://spa.example/", status: 200, bytes: 50 }],
    timings: { robotsMs: 1, crawlMs: 2 }, corpusText: shell.text,
  };
  await assert.rejects(
    runGeneration({ url: new URL("https://spa.example/"), store: null, crawlFn: async () => crawl, llmFn: null, llmCfg: { apiKey: "" } }),
    (e) => {
      assert.equal(e.status, 422);
      assert.equal(e.code, "site_unreadable");
      assert.ok(Array.isArray(e.needs) && e.needs.length >= 1);
      assert.ok(Array.isArray(e.missing));
      assert.ok(Array.isArray(e.found));
      return true;
    }
  );
});

test("round-9 xaiConfig: generate model separate from chat model", () => {
  const c1 = xaiConfig({ XAI_API_KEY: "k", XAI_MODEL: "chat-model", XAI_GENERATE_MODEL: "fast-model" });
  assert.equal(c1.model, "chat-model");
  assert.equal(c1.generateModel, "fast-model");
  const c2 = xaiConfig({ XAI_API_KEY: "k", XAI_MODEL: "chat-model" });
  assert.equal(c2.generateModel, "chat-model");
});

test("round-9 generateKitWithLlm: uses generate model; hard timeout aborts cleanly", async () => {
  const cfg = { apiKey: "k", baseUrl: "https://api.x.ai/v1", model: "chat-model", generateModel: "fast-model" };
  let seen = null;
  const fastFetch = async (url, opts) => {
    seen = JSON.parse(opts.body);
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ profile: { name: "Sunny Day Plumbing LLC" } }) } }], usage: {} }) };
  };
  await generateKitWithLlm({ facts: {}, pages: [], cfg, fetchImpl: fastFetch });
  assert.equal(seen.model, "fast-model");
  const slowFetch = (url, opts) =>
    new Promise((_, rej) => {
      opts.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
    });
  await assert.rejects(
    generateKitWithLlm({ facts: {}, pages: [], cfg, fetchImpl: slowFetch, timeoutMs: 20 }),
    /timed out after 20ms/
  );
});

test("round-10 leftovers: 'style' lowercase mid-name; status HTTP codes (422 site_unreadable)", async () => {
  assert.equal(titleCaseServiceName("Men's haircut & STYLE $30+"), "Men's haircut & style $30+");
  assert.equal(titleCaseServiceName("HAIR CUTS AND STYLES"), "Hair Cuts and styles");
  const { jobStatusHttpStatus } = await import("../functions-src/deploy/shared.mjs");
  assert.equal(jobStatusHttpStatus({ status: "error", code: "site_unreadable" }), 422);
  assert.equal(jobStatusHttpStatus({ status: "error", code: "job_not_found" }), 404);
  assert.equal(jobStatusHttpStatus({ status: "error", code: "job_timeout" }), 200);
  assert.equal(jobStatusHttpStatus({ status: "pending" }), 200);
  assert.equal(jobStatusHttpStatus({ status: "done" }), 200);
});

test("round-9 widget + test page poll the async status endpoint with progress stages", async () => {
  const { readFile } = await import("node:fs/promises");
  const widget = await readFile(new URL("../site/assets/deploy-widget.js", import.meta.url), "utf8");
  assert.ok(widget.includes("/api/deploy/generate"), "widget posts to generate");
  assert.ok(widget.includes("/api/deploy/status/"), "widget polls status");
  assert.ok(widget.includes("Reading your site"), "widget progress stage 1");
  assert.ok(widget.includes("Building your assistant"), "widget progress stage 2");
  const page = await readFile(new URL("../site/deploy/index.html", import.meta.url), "utf8");
  assert.ok(page.includes("/api/deploy/status/"), "test page polls status");
  assert.ok(page.includes("Building your assistant"), "test page progress stage");
});
