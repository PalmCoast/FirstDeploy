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

test("renderPreviewHtml: noindex, widget, unknowns shown", () => {
  const crawl = fixtureCrawl();
  const facts = extractFacts(crawl.pages, crawl.rootUrl);
  const kit = buildFallbackKit({ facts, crawl });
  kit.id = "dk_test123";
  const html = renderPreviewHtml(kit);
  assert.match(html, /noindex/);
  assert.match(html, /deploy-widget\.js" data-deploy-id="dk_test123"/);
  assert.match(html, /Unknowns \(never guessed\)/);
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
