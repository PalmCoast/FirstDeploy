# Phase 1 "Deploy in 2 Minutes" engine — test report

Branch: `cursor/deploy-2min-engine-beff` → PR to `main` (owner reviews; do not merge yet).

## What shipped in this PR

| Piece | Where |
|---|---|
| Engine core (validate → robots → crawl → extract → ground → kit) | `functions-src/deploy/shared.mjs` |
| xAI client (kit generation + chat) | `functions-src/deploy/llm.mjs` |
| `POST /api/deploy/generate` | `functions/deploy-generate.mjs` (bundled) |
| `POST /api/deploy/chat` | `functions/deploy-chat.mjs` (bundled) |
| `GET /api/deploy/kit/:id` | `functions/deploy-kit.mjs` (bundled) |
| `GET /deploy/preview/:id` | `functions/deploy-preview.mjs` (bundled) |
| Embeddable widget | `site/assets/deploy-widget.js` |
| Internal test page | `site/deploy/index.html` (noindex, unlisted) |
| Tests | `tests/deploy.test.mjs` (16 tests) |
| Live-test CLI / local harness / screenshots | `scripts/deploy-live-test.mjs`, `scripts/preview-harness.mjs`, `scripts/screenshot-previews.mjs` |

Authored sources live in `functions-src/`; `npm run build:functions` bundles them into
single-file functions in `functions/`, matching the repo's existing pattern
(`go.mjs` etc. are committed bundles). Existing pages, SEO tags, UTM/`client_reference_id`
handling, PostHog events, `/go/*` and Stripe links are untouched — the only edit to an
existing file is an append-only `noindex` block in `site/_headers` for `/deploy/*`.
No pricing was added. Palette is the site's existing navy/cyan.

## How it works

1. **Validate + SSRF guard** — http/https only, no credentials, ports 80/443 only,
   private/reserved IP literals rejected, every DNS answer checked (any private
   A/AAAA rejects the host), redirects followed manually with re-validation per hop.
2. **Crawl politely** — robots.txt parsed for `FirstDeployBot` (fallback `*`),
   crawl-delay honored (capped), homepage + up to 5 scored same-domain pages
   (about/services/contact/faq/hours…), 1.5 MB/page cap, 12 s/request timeout,
   50 s crawl deadline, concurrency 3.
3. **Extract facts** — name (JSON-LD → og → title → body patterns), services,
   hours, city/region-level location only (street addresses are never stored),
   phone/email (tel:/mailto: preferred), FAQs (JSON-LD FAQPage, `<details>`,
   Q→A heuristics), tone signals.
4. **Generate kit** — with `XAI_API_KEY`, the LLM drafts profile/prompts/FAQs/demo
   questions from the crawled text only; server then blends in deterministic facts
   and **grounds** the result: any phone/email/location/FAQ not found in the crawl
   is dropped or nulled and recorded in `kit.grounding.dropped`. Mandatory
   call-handling + grounding rules are appended server-side verbatim. Without a key,
   the deterministic extractor builds the kit alone (see caveat below).
5. **Store** — kits in Netlify Blobs store `deploy-kits` by id; URL→id cache for 24 h
   (repeat runs of the same URL are free). Preview at `/deploy/preview/<id>`.
6. **Chat** — answers from the kit only (LLM when keyed, deterministic matcher
   otherwise); refuses off-topic, never invents prices/hours, offers to take a
   message when unsure, handles booking/escalation intents explicitly.
7. **Abuse basics** — per-IP rate limits (generate 5/h, chat 30/min, daily cap),
   body-size caps, honeypot field, optional `DEPLOY_TEST_TOKEN` gate, cross-origin
   POST rejection on generate.

## Live test results (2026-12-10, no XAI key in runner env → deterministic mode)

Timings are crawl+extract only; with a key add one generation call (see cost note).

| Site | Total | Pages | FAQs | Unknowns (never guessed) |
|---|---|---|---|---|
| https://renwater.com (REN Water, Daytona Beach FL — resolves, Shopify) | 691 ms | 6 | 12 | hours |
| https://www.discounttire.com/store/fl/palm-coast | 94 ms | 2 | 0 | whatTheySell, services, hours, location, phone, email |
| https://www.smalltownrootsorganicsalon.com (Palm Coast) | 242 ms | 3 | 4 | name, hours |
| https://www.lapiazzacafe.com (La Piazza Café, Palm Coast) | 184 ms | 6 | 5 | email |

Details per site are in the JSON files next to this report; screenshots with the
widget mid-conversation are in `screenshots/` (transcript alongside).

### Honest caveats from the live runs

- **Discount Tire Palm Coast page is a JS app shell** (~1.4 MB HTML, no store facts
  in the raw payload; we fetched 2 such shells). The engine correctly returns mostly
  unknowns instead of inventing a Palm Coast store profile. Phase 2 could add a
  rendered-crawl fallback for SPA-only sites; HTTP-only crawling cannot see the
  store details.
- **Tony's Touch Auto Repair (tonystouchauto.com) was attempted first** for the
  second Palm Coast slot: the domain did not resolve from the test runner
  (`ENOTFOUND` on A and AAAA; curl via a proxy got a cached answer once). The
  engine correctly reported `dns_failed`. Substituted **La Piazza Café**
  (lapiazzacafe.com), a real Palm Coast small business.
- **Deterministic services lists can be marketing-flavored** (headings like
  REN's "Better-tasting water at every tap"). With an LLM key the services/FAQ
  wording is rewritten from the same grounded text; phone/email/location grounding
  checks apply either way.
- **No LLM run was captured in this environment** (no `XAI_API_KEY` available to
  the agent). The LLM path is code-complete, unit-covered for parsing/grounding
  via fixtures, and falls back safely on any error — but the first keyed run
  should be eyeballed on the deploy preview. Total time with LLM is expected to
  stay well under 2 minutes (crawl ≪ 1 s on these sites + one fast-model call).

## Cost per run (LLM)

Token budget per generation: ~5–6k input (system prompt + facts + ≤18k chars of
page text) and ~2k output (kit JSON). Chat turns: ~0.6k in / ~80 out.

- At grok-4.1-fast list pricing ($0.20 / $0.50 per 1M tokens): **≈ $0.002 per kit**.
- At grok-4.3 pricing ($1.25 / $2.50 per 1M; xAI currently routes 4.1-fast there):
  **≈ $0.012 per kit**, chat turns well under $0.001 each.
- Netlify function duration + Blobs writes are negligible at this volume; the
  24 h URL cache makes repeat generations of the same site free.

## Env vars the owner must set (Netlify → Environment variables)

Required for the LLM path (engine still works without it, deterministic mode):

- `XAI_API_KEY` — xAI API key. Never logged; only read in `functions-src/deploy/llm.mjs`.

Optional:

- `XAI_MODEL` — default `grok-4.1-fast-non-reasoning`. Per Dec 2026 xAI docs this
  model is routed to Grok 4.3; set `XAI_MODEL=grok-4.3` if you prefer the direct name.
- `XAI_BASE_URL` — default `https://api.x.ai/v1`.
- `DEPLOY_TEST_TOKEN` — when set, `/api/deploy/generate` requires header
  `x-deploy-token` (the internal test page prompts for it once). Recommended until
  the public page (phase 2) adds its own abuse controls.
- `DEPLOY_RATE_GENERATE_PER_HOUR` (default 5), `DEPLOY_RATE_CHAT_PER_MIN`
  (default 30), `DEPLOY_DAILY_CAP` (default 100 per IP per day).

No new Netlify config is needed: routes come from each function's `config` export
(same pattern as `/go/:name`); Blobs store `deploy-kits` is created on first write.

## What phase 2 needs for phone provisioning

- A telephony provider account (Twilio/Vonage/Telnyx or an xAI voice partner):
  buy a local number (area-code selectable), point its voice webhook at us.
  US numbers typically need business name/address for carrier KYC; SMS features
  separately need A2P 10DLC registration.
- Number → kit mapping: provisioned number binds to `kit.id`; the webhook loads
  `kit.voiceAgent` (system prompt + greeting + call rules are already in the kit)
  into the xAI voice agent for that number.
- Webhook signing secret env var for the provider; call/message delivery to the
  owner (email/SMS from Stripe checkout metadata), recording-consent disclosure
  per state law, and a voicemail/take-message fallback already modeled in the kit.
- Budget line: ~$1/mo per number + per-minute voice charges (provider-dependent).

## Open questions

1. Function timeout: `deploy-generate` requests `timeout: 120` in its config.
   If the site's Netlify plan caps synchronous functions lower, worst-case slow
   crawls + LLM could 504 — phase 2's planned background-function + progress
   screen removes this concern entirely. Worth confirming which behavior the
   deploy preview shows.
2. Should `/deploy/` (test page) stay public-but-unlisted, or sit behind
   `DEPLOY_TEST_TOKEN` only? Currently the token gates generation, not page view.
3. SPA-only sites (Discount Tire pattern): accept thin kits, or add a
   rendered-crawl tier in phase 2? Rendered crawling costs more per run and
   needs a browser in the function — likely a paid-tier feature.
4. Blobs rate counters are eventually consistent — fine as an abuse brake, but
   the public launch may want a stronger limiter (edge/env-based) with global caps.
5. Kit retention/expiry: previews currently never expire. Phase 2 should decide
   a TTL and a way for a business to claim/regenerate its kit.

## Verification performed

- `npm test` — 16/16 node tests pass (URL/SSRF validation, robots, extraction,
  grounding drops, chat intents + refusal, rate-limit windows, preview render,
  injected-fetch crawl incl. DNS-rebinding rejection).
- `npm run build:functions` — esbuild bundles succeed; `@netlify/zip-it-and-ship-it`
  discovers all 4 new functions alongside the existing 3.
- Live CLI runs above; harness-served previews screenshotted with real widget
  conversations (`screenshots/transcript.json`).
- `netlify build` could not run in the agent environment (site not linked /
  no Netlify auth) — the deploy preview on this PR is the authoritative build check.

---

## Round 2 fixes (2026-12-10, after live preview test with grok-4.3)

Owner's live LLM test on deploy-preview-38 passed grounding for phones, emails,
hours and prices, and chat behaved well. Six fixes landed on the same branch:

1. **Default model** — `grok-4.1-fast-non-reasoning` 404s at xAI; default is now
   `grok-4.3` (`functions-src/deploy/llm.mjs`), `XAI_MODEL` still overrides.
   LLM failures now log loudly (`LLM KIT GENERATION FAILED …` / `LLM REPLY FAILED …`
   with model + error, check-your-env hint) in generate/chat handlers and the CLI,
   in addition to being recorded in `kit.grounding.llmError`. Fallback behavior unchanged.
2. **Mobile overflow** — `.meta`, table cells, links, headings and `<pre>` on the
   preview page now use `overflow-wrap:anywhere`. Verified in Chromium at 390px:
   `scrollWidth == innerWidth == 390` (was 837px). See `screenshots/mobile-renwater-390.png`.
3. **Junk services** — new `serviceJunkReason()` predicate (shared by extraction and
   grounding): rejects footer/review labels ("Last Yelp"), event names ("New Years
   Eve Party"), benefit claims ("Better showers and baths", "The benefits of…",
   verb-led benefit headings), CTAs and booking prompts, second-person lines.
   Source priority is now JSON-LD offers > embedded JSON > list items > headings —
   which is what finally surfaces REN's real offerings (Whole House Water
   Filtration, Water Softeners & Conditioners, UV Purification, …).
4. **Name grounding** — names are never reconstructed from the hostname anymore
   (extractor), LLM names must appear in the crawl corpus or they are nulled
   (`groundKit`), and the voice greeting is rebuilt server-side: grounded name
   only, otherwise "Thanks for calling — how can I help?". Small Town Roots now
   correctly yields `name: unknown` + generic greeting in deterministic mode
   (the site body never states a full business name).
5. **Policy claims** — LLM prompt now forbids inventing policies (booking,
   walk-ins, cancellations, payments). Server-side, policy sentences in LLM
   prompt bodies are scrubbed in `groundKit` unless the sentence appears on the
   site (corpus check), before the mandatory take-a-message/booking-request
   rules are appended. The REN "We don't book appointments" class of claim is
   removed and recorded in `grounding.dropped`.
6. **JS-rendered sites** — new tier-2 extraction from raw HTML: embedded JSON
   payloads (`__NEXT_DATA__`, `application/json` app state, JSON-LD) walked for
   name/phone/email/hours/address/services, itemprop metas, og/twitter
   descriptions, plus a key-pattern sweep for unparseable payloads. Corpus for
   grounding now includes meta/embedded data. If a site still yields <2 strong
   facts, generate returns **422 `site_unreadable`** with a plain-language
   explanation, what we need, and found/missing lists — no empty kit is stored.

Testing note: the embedded-JSON walker initially had a dangling-else bug that
made the services branch unreachable; the new unit tests caught it (24→25 tests).

### Round-2 live rerun (local, deterministic — no preview token / no XAI key in agent env)

| Site | Result | Total | FAQs | Notes |
|---|---|---|---|---|
| renwater.com | kit | 681 ms | 12 | services now real offerings; greeting grounded |
| discounttire.com/store/fl/palm-coast | **422 site_unreadable** | 81 ms | 0 | tier-2 found only stray service strings; clear "couldn't read" result, no kit stored |
| smalltownrootsorganicsalon.com | kit | 168 ms | 4 | name stays unknown (honest), generic greeting, only hours+name unknown |
| lapiazzacafe.com | kit | 176 ms | 5 | services now real (Catering Menu, Banquet Room, …) |

`npm test`: 25/25 pass, including a mocked-LLM end-to-end grounding test
(hallucinated name/policy/junk service all corrected), embedded-JSON tier test,
unreadable-detection test, and mobile-CSS assertions. Bundles rebuilt; kits and
screenshots in this directory are the round-2 outputs.

## Round 3 fixes (owner live test of b3441ff on preview, grok-4.3)

Passing already: mobile, Discount Tire 422 on fresh URLs, La Piazza services,
Small Town greeting, REN chat. Fixed:

1. **Stale URL cache**: cache keys now embed `ENGINE_VERSION` (bumped 1 → 2,
   key `url/<sha256>/v2`), and a cached kit is only served if it is current-version
   AND passes the readability gate (`cachedKitUsable`); otherwise the request
   crawls fresh and 422s if still unreadable. No more pre-fix empty kits.
   Kit JSON `version` is now 2.
2. **Policy scrub**: negative-policy detection broadened — any
   don't/do not/no/never/not + schedule/book/appointments/deliver/take/accept/
   arrange/confirm/... claim is dropped unless the crawled text grounds it.
   Regression test uses the exact observed sentence ("We don't schedule
   appointments, but I can take your details…").
3. **Placeholders**: `[Name]`, `{name}`, `<agent>`-style tokens are stripped from
   all generated text (`stripPlaceholders`, applied in `groundKit` and
   `finalizeKit`, URLs/ids exempt) before serving.
4. **Services tightening**: nav-menu labels, audience/home-type lists ("Condos
   and townhouses", "Utility closets…"), content hubs (Compare Systems, Learning
   Center, City/Well Water), documents, badges (warranty/free shipping/returns),
   and CTAs are rejected; mega-menu product categories are kept via a strict
   last-tier nav scan; a service equal to the tagline is dropped.
5. **FAQ quality**: meta-prefixed answers ("From our website: …"), tagline-repeat
   answers, and duplicate answers are rejected in grounding; the fallback builder
   dedupes, skips tagline-equal entries, and only adds the generic "what they sell"
   FAQ when the description is substantive.

Local deterministic rerun: REN services now real offerings (installations, UV,
RO, replacements) with the called-out junk gone; Small Town services honestly
empty deterministically (its list lives behind booking — the LLM path grounds
content from crawled text, now without tagline-repeat/meta FAQs); Discount Tire
still `site_unreadable`; La Piazza unchanged-good. Tests 32/32.

## Round 4 fixes (owner live test of b23a016 on preview, grok-4.3)

Passing already: cache v2, Discount Tire 422, REN policy scrub, placeholders,
La Piazza, REN chat, 390px. Two failures fixed:

1. **REN services (LLM path)**: extraction tiers now prefer JSON-LD offers >
   JSON-LD Product/Service names > embedded JSON > nav product categories >
   dash/service text lines > product-page items > list items > headings
   (cap 8, was 12). `serviceJunkReason` hard-rejects the exact leaked strings:
   spec-table rows ("Carbon stage Chlorine, taste and odor", "Lead/VOC or PFAS
   Ultimate tiers only"), about/story headings ("Why REN Water was started",
   "Our experience and commitment"), benefit-outcome lines ("Treated water
   everywhere"), support/help hubs ("Support & Install Center", "Help by
   topic", "Support beyond the sale"), and installation-guide/manual titles
   ("…Installation", manual/PDF titles). `groundKit` then backfills survivors
   from the high-confidence crawl tiers, so the real mega-menu catalogue
   (Whole House Water Filtration, Complete Combo Protection, Water Softeners
   & Conditioners, Compact Filtration Systems, UV Purification) always wins.
   Deterministic REN now returns exactly that catalogue (+ Reverse Osmosis,
   Filter Replacements & Maintenance from the manuals page headings).
2. **Small Town Roots empty services/FAQs**: root causes found by live crawl —
   (a) its services are dash-prefixed text lines on the homepage, not `<li>`
   or headings; now captured via a service-lines tier (deterministic list:
   Hair cuts and styles, Full Natural Hair color, Smoothing treatments, Hair
   extensions). (b) In the LLM path, junk entries overrode deterministic
   facts pre-grounding and were then all dropped. Grounded items now survive:
   grounding backfills from crawl tiers/facts when the LLM list empties, FAQ
   top-up to 6 from grounded fallback FAQs, lenient sourceUrl matching with
   rewrite-to-best-page for grounded answers (still dropping tagline repeats,
   meta prefixes, duplicates, ungrounded phones/emails). Deterministic FAQs
   now 6, incl. "Who owns the business? — Chris and Rebecca" and the Vagaro
   booking line, both derived from site text. `/specialities` is also crawled
   now (page scoring).

`ENGINE_VERSION` bumped 2 → 3 (cache keys `…/v3`) so preview URLs cached under
v2 regenerate with these fixes. Tests 41/41 (9 new round-4 tests with the exact
reject/keep strings).

**LLM latency (~8s → ~18-22s)**: checked prompt history. Round 2/3 prompt
additions were small (~250 system tokens total: name/policy bullets, FAQ
quality clause, placeholder line) plus up to 1200 chars/page embedded data.
The step change coincides with the round-2 default-model switch from
`grok-4.1-fast-non-reasoning` to `grok-4.3` (reasoning model; the old default
404s at xAI), combined with the long 10-15-FAQ / 3200-token output ask.
Trimmed: total page text 18k → 12k chars (per-page 4000 → 2600, embedded data
1200 → 600), FAQ ask 10-15 → 6-10 concise 1-2-sentence answers, `max_tokens`
3200 → 2400, and a one-line services-quality rule added. No local LLM key to
re-time; preview kit timings will show the effect.

## Round 5 fixes (owner live test of 1a900e0 on preview, grok-4.3)

Passing already: cache v3, Discount Tire 422, REN services, Small Town services
+ 6 FAQs, REN chat, 390px, ~3s faster. Fixed:

1. **Booking rule no longer LLM-authored**: `detectBookingMethod` scans crawled
   text/links for an explicit method (book online/through a provider such as
   Vagaro, call-to-book, phone-in reservations, email booking) with its source
   page. `bookingRequest` and the mandatory prompt booking line are built
   deterministically: method stated with citation when found, otherwise the
   fixed neutral line "I'd be happy to take your details and have the team
   follow up." The LLM is instructed to leave `bookingRequest` empty, and
   grounding overwrites it regardless. A final negative-claim check now runs
   over ALL voice-script text (prompts, greeting, call-handling rules) and FAQ
   answers: any sentence pairing don't/do not/no/never/not/only with
   book/appointment/schedule/reservation/deliver/accept/walk-in stems is
   dropped unless the crawl makes an equivalent claim. Regression test uses
   the exact sentence "We don't take bookings over the phone, but I can take
   your request and pass it to the team."
2. **La Piazza menu notes**: dietary/menu modifiers (gluten-free, vegan/
   vegetarian option, substitutions, "add $4.00") rejected as services.
   Deterministic services back to Catering Menu / Valentine's Day Menu / Our
   Banquet Room / Online Orders & Gift Cards.
3. **Conflicting sources → kit warnings**: La Piazza says both "Book Online"
   and phone-in reservations, so the kit now carries a `warnings` array
   surfaced on the preview under "Owner review — please confirm": neither
   method is stated strongly, the booking line offers the neutral follow-up
   plus "call (386) 246-6366 to reserve" (phone is grounded), and all
   booking-claim sentences are scrubbed even when individually grounded.
4. **Small Town Roots polish**: odd site casing normalized in generated text
   ("meN's haircut & STYLE" → "Men's haircut & style"; "PARTIAL Highlights"
   → "Partial Highlights $150+"; acronyms/state codes preserved); CTA lines
   ending in "?" ("Feel like chatting?", "Still stuck?") dropped as FAQs while
   noun-phrase questions ("Low water pressure?") are kept; price-bearing
   variants overlapping a generic service are deduped (Women's/Men's $65+/$30+
   fold into "Hair cuts and styles"; distinct priced highlights kept);
   business name now taken from the footer copyright line ("Copyright Small
   Town Roots 2021" → "Small Town Roots", unknown no longer).

`ENGINE_VERSION` bumped 3 → 4 (cache keys `…/v4`). Tests 49/49 (8 new round-5
tests). Live deterministic rerun: REN bookingRequest is the neutral line and
no invented claim appears anywhere in the kit; La Piazza warning present with
clean services; Small Town name/services/FAQs/casing all correct; Discount
Tire still `site_unreadable`; mobile re-verified at 390px.

## Round 6 fixes (owner live test of 0a849ef on preview, grok-4.3)

Passing already: v4 cache, DT 422, REN neutral booking, negation grep clean,
REN services, La Piazza services + owner-review warning, STR name/FAQs, 390px.
Regressions fixed:

1. **Casing normalizer brand safety**: round-5 normalization lowercased
   all-caps tokens, turning "REN Water" into "Ren Water"/"ren Water" across
   profile, greeting, prompts, and page title, and mangled camelCase log
   paths ("profile.whatTheySell" → "profile.Whattheysell" variants in drops).
   Rewritten rules: only (a) lowercase-then-single-capital broken tokens
   ("meN's" → "Men's") and (b) runs of 3+ consecutive ALL-CAPS words are
   touched, and only case is ever changed — letters are never substituted
   ("BALAYAGE/FOILYAGE" can no longer become "Balayage/Foliage"; the
   substitution seen live was the LLM's, and our normalizer is case-only by
   construction). Tokens appearing in that exact casing in the site's
   title/OG/logo fields, or 2+ times anywhere in the crawl, are protected —
   "REN" qualifies on both counts. The grounding-log subtree and
   `profile.name` are never walked. Additionally the business name is
   re-cased to the site's own casing (`siteCasedName`) and every
   case-insensitive mention of it in the kit is rewritten to that casing, so
   LLM outputs like "Ren Water" in prompts/greetings are corrected while the
   site's "REN Water" is preserved everywhere (14 exact mentions in the live
   deterministic kit, zero bad-casing variants; unit-tested incl. chat prompt
   and greeting).
2. **STR overlapping services**: dedupe policy flipped to specifics-win,
   consistently: when gendered/priced variants exist ("Women's haircut &
   style $65+", "Men's haircut & style $30+"), the generic umbrella ("Hair
   cuts and styles", stem-subset of a specific) is dropped; without specifics
   the generic survives. Live deterministic STR list now: Full Natural Hair
   color, Smoothing treatments, Hair extensions, Women's/Men's haircut & style
   (priced), PARTIAL Highlights $150+, FULL HIGHLIGHTS $190+.
3. **LLM latency (STR 30s vs 17s)**: round-5 prompt delta was one ~110-token
   booking-rule bullet; crawl size for STR is unchanged budgets-wise (its
   whole page text is ~4.9k chars, well under caps; the /specialities page
   was already crawled in round 4). The swing is output-side variance on the
   reasoning model. Trimmed anyway: page budget 12k → 9k chars (per-page
   2600 → 2000, embedded data 600 → 400; REN prompt drops 12,000 → 9,000
   chars measured), FAQ ask 6–10 → 5–8, `max_tokens` 2400 → 2000. No local
   LLM key to re-time; preview `timings` will confirm. If STR stays >20s, the
   remaining lever is a non-reasoning `XAI_MODEL`.

`ENGINE_VERSION` bumped 4 → 5 (cache keys `…/v5`). Tests 53/53 (4 new round-6
tests; two round-5 casing/dedupe assertions updated to the new specified
behavior). Live rerun: REN name/casing clean, STR specifics kept, La Piazza
warning now cites the exact homepage-vs-about contradiction, Discount Tire
still `site_unreadable`, mobile re-verified at 390px.

## Round 7 polish (owner live test of dbf2529 — all important items pass, ~19-20s LLM)

1. **Service-name title-casing**: service names now title-case any ALL-CAPS
   token (even 1-2-word runs) unless it is a protected brand token from the
   site's title/OG/name fields. "Men's haircut & STYLE" → "Men's haircut &
   Style", "PARTIAL Highlights" → "Partial Highlights", "FULL HIGHLIGHTS" →
   "Full Highlights"; "REN" stays protected via the REN Water title. The
   general text normalizer is unchanged (brand safety from round 6 intact);
   letters are never substituted ("BALAYAGE/FOILYAGE" → "Balayage/Foilyage").
2. **Priced specifics survive the cap**: diagnosis — STR's priced lines were
   captured, but homepage generics filled the first cap slots and selection
   cut at 8 before Lasio/Balayage. Extraction now collects up to 16
   candidates and selection prefers priced specifics up to the cap of 8.
   Live STR services: Women's haircut & style $65+, Men's haircut & Style
   $30+, Partial Highlights $150+, Full Highlights $190+, Lasio keratin
   treatment $240+, Balayage/Foilyage $220+, Shampoo And Blowout $40+,
   Conditioning Treatment $25.
3. **Hours formatting**: new `formatHours` parses per-day lines and ranges
   (12h and 24h clocks, closed days, multi-pair lines), groups consecutive
   days with equal hours, merges wraparound closed days, and drops a shared
   meridiem: La Piazza's FAQ is now exactly "Our hours are: Tue–Sat 4–9pm;
   closed Sun–Mon." (was days run together with spaces).

`ENGINE_VERSION` bumped 5 → 6 (cache keys `…/v6`). Tests 57/57 (4 new round-7
tests). Live rerun: REN unchanged-clean (name/services/booking), STR title-
cased priced catalogue, La Piazza formatted hours + warning intact, Discount
Tire still `site_unreadable`, mobile re-verified at 390px.

## Round 8 polish — final engine round (live test of 5627945 passes everything important; LLM ~19-20s)

1. **Balanced service selection**: cap raised 8 → 10. Selection now reserves
   slots for distinct homepage/nav categories: a category with a priced
   variant sharing a content token is represented by that variant (e.g.
   "Smoothing treatments" → "Lasio keratin treatment $240+"), unmatched
   categories survive as themselves, then remaining slots fill with priced
   specifics. Live STR: Hair extensions (consult required) survives as a
   category, plus 8 priced specifics (Women's/Men's haircuts, Partial/Full
   highlights, Lasio, Balayage/Foilyage, Shampoo and Blowout, Conditioning
   Treatment). Near-duplicate subsets also collapse ("Hair extensions" folds
   into "Hair extensions (consult required)"), and question/support-hub/
   instruction/code-fragment headings no longer leak into the deterministic
   tail (REN deterministic list ends at the real catalogue).
2. **Minor words in title-casing**: and/or/of/the/with/a/an stay lowercase
   mid-name — "Shampoo And Blowout" → "Shampoo and Blowout", first-word
   minors keep their capital.
3. **Proper-noun/provider casing**: generated text re-cases known
   providers/brands and crawl-evidenced proper nouns to their capitalized
   forms everywhere (prompts, FAQs): the fallback booking FAQ now reads
   "Book online through Vagaro …" instead of "…through vagaro …". Applied in
   grounding and finalize; URLs/ids/logs exempt.
4. **Latency check**: round 7 changed zero lines in `llm.mjs` (verified via
   git diff) and the 16-candidate collection is deterministic-side only —
   the prompt sees facts.services growing 8 → 10 items (~50 chars on a
   5-9k-char prompt, <1%). The 19-20s → 22-25s drift is model-side variance,
   not prompt growth, so the prompt was left as-is per instructions.

`ENGINE_VERSION` bumped 6 → 7 (cache keys `…/v7`). Tests 61/61 (4 new round-8
tests; cap assertions updated 8 → 10). Live rerun: REN/STR/La Piazza kits
clean as above, Discount Tire still `site_unreadable`, mobile re-verified at
390px. Engine work stops here; next brief is the firstdeploy.ai landing page
+ checkout.

## Round 9 fixes (owner live test of 2a34ae7 — 504 timeouts + casing regression)

1. **Generation is now async** (`deploy-generate-background` + `deploy-status`):
   live test showed sync functions 504 "Inactivity Timeout" at ~30.8s while the
   function kept running and cached (REN: 42.7s total / 41.8s LLM). POST
   `/api/deploy/generate` now returns the cached kit (200) when fresh, else
   creates a job record in Blobs (`job/<id>`, with a random per-job token),
   triggers the Netlify Background Function, and returns
   **202 `{jobId, status:"pending", statusUrl}`**. The background function runs
   the shared `runGeneration` pipeline (extracted into `shared.mjs`, also used
   by the sync handler as an inline fallback if the background trigger fails —
   e.g. local dev), updates the job stage ("Reading your site…" →
   "Building your assistant…"), then writes done (kit id + preview URL + kit +
   timings) or error (code, incl. 422 `site_unreadable` with
   needs/missing/found). `GET /api/deploy/status/:jobId` normalizes records via
   `describeJobStatus` (pending >10min → `job_timeout`; unknown id → 404
   `job_not_found`). Widget gained a generate mode (`data-mode="generate"`,
   `__fdChat.generate(url)`) and the `/deploy/` test page polls every 2s with a
   stage + elapsed-seconds progress line; kit-id embed mode is unchanged.
   LLM hardening: hard **45s timeout** on generation (`GENERATE_TIMEOUT_MS`,
   clean "timed out after 45000ms" error → loud log + deterministic fallback),
   and a separate **`XAI_GENERATE_MODEL`** (defaults to `XAI_MODEL`) so a fast
   non-reasoning model can be A/B-tested for generation while chat keeps
   `XAI_MODEL`.
2. **Proper-noun casing restricted** (round-8 regression): the pass now only
   re-cases tokens that are (a) known providers/brands, or (b) title/OG/name
   tokens that are **not common dictionary words** and whose lowercase form is
   **not used mid-sentence in the crawl**, or (c) capitalized mid-sentence ≥2×
   in the crawl under the same exclusions. Engine-authored text is exempt:
   `callHandlingRules` skipped entirely and system prompts only re-cased before
   the server-appended mandatory-rules marker. Live deterministic kits now read
   "Whole-house water filters, salt-based and salt-free softeners, UV and well
   water systems", "Replace the carbon stage or media", "Leak at a filter
   housing", "clean and lubricate", "over a year old" — all lowercase — while
   "REN Water" and "Vagaro" stay capitalized. Unit tests pin the exact owner
   strings plus "italian restaurant / specific price / with name / their name".
3. **STR homepage categories represented**: `serviceJunkReason` now counts
   content words excluding `&` and price tokens, so
   "Color Touch up & blow dry $105+" (5 content words) is no longer dropped as
   a "sentence". Live STR kit: natural/organic color represented by the priced
   Color Touch item, smoothing represented by Lasio keratin treatment,
   Hair extensions kept alongside 8 priced specifics.

`ENGINE_VERSION` bumped 7 → 8. Tests 70/70 (9 new round-9 tests). Live
deterministic rerun: REN (name/services/neutral booking, hours honestly
unknown), STR (balanced services, Vagaro casing), La Piazza (grouped hours FAQ
"Tue–Sat 4–9pm; closed Sun–Mon", online-vs-phone-in conflict warning),
Discount Tire still `site_unreadable`; screenshots regenerated, mobile
re-verified at 390px (scrollWidth == innerWidth, no overflow). Note: with
`XAI_API_KEY` set on the preview, first-time generation now completes via the
background function and the client polls status — the owner live test should
confirm no 504s and watch `XAI_GENERATE_MODEL` latency if set.

---

## Round 10 — Deploy in 2 Minutes goes public + Stripe commerce (2026-12-10)

Same branch/PR #38, not merged. Daniel approved live Stripe pricing on
acct_1SqPSHFJWYd4pYux (Palm Coast AI): Keep It = $49 one-time setup
(price_1UkvzBFJWYd4pYuxQBmPBJJC) + $29/mo (price_1UkvzBFJWYd4pYuxTxZzutPa,
prod_VmUz8vosJPPU37); Agency = $199/mo (price_1UkvzCFJWYd4pYuxFh6PObhw,
prod_VmUzqbpgVjFCDo), up to 10 white-label client sites, no First Deploy
branding.

### Built
- **Public landing `/deploy/`** (indexable now; noindex kept on
  `/deploy/preview/*` and `/deploy/success/*` only): paste-URL hero →
  free preview (async generate + status polling retained), preview
  section with services/demo questions/live widget, Keep It + Agency
  plan cards, how-it-works, no-guessing grounding section, FAQ, footer
  "First Deploy · Palm Coast, FL". Open Graph + X large-card tags with
  new 1200x630 navy/cyan share image (`/deploy/og-deploy.png`, headline
  "Paste your URL. Meet your AI assistant."). No orange/rust, no
  competitor names, no invented numbers, no money-back/guarantee/
  free-trial wording (enforced by tests).
- **Server-side Stripe Checkout** (`POST /api/deploy/checkout`): Keep It
  = subscription mode with both line items (setup first, then monthly);
  Agency = subscription mode, client_reference_id = agency account id.
  Metadata: source/site/plan/kit_id/account_id + UTMs; subscription
  metadata mirrors them. Key from existing `STRIPE_SECRET_KEY`; never
  logged. Same-origin + honeypot + rate limit like generate.
- **Webhook** (`POST /api/stripe/webhook`, same endpoint/secret as the
  existing go-deposit flow, whose behavior is preserved):
  `checkout.session.completed` + `async_payment_succeeded` with
  metadata.source=deploy-checkout unlock the kit in Blobs
  (paid=true, plan, customer, subscription), idempotent per session via
  `deploy-order/<sessionId>`; `customer.subscription.deleted` relocks
  the kit (and Agency-linked kits). Signature verified HMAC-SHA256 with
  300s tolerance using `STRIPE_WEBHOOK_SECRET`. Server-side PostHog
  `paid` event fires once per session.
- **Success page** `/deploy/success?session_id=...`: verifies the session
  server-side (`GET /api/deploy/checkout-status`); paid state shows the
  embed snippet (copy button), kit download (`GET /api/deploy/download/:kitId`
  re-verifies payment server-side), and next steps. Unpaid/unknown
  sessions show preview-only messaging — no embed/download.
- **Delivery email** via the repo's existing AgentMail path
  (`POST api.agentmail.to/v0/inboxes/{inbox}/messages/send`, inbox
  hivesales@agentmail.to): embed code + download link. No-op without
  `AGENTMAIL_API_KEY`; a configured-but-failed send returns 500 from the
  webhook so Stripe retries only the email step.
- **PostHog**: `buy_click` on each plan button (plan, kit_id, UTMs via
  sendBeacon), server `checkout_started` from the checkout function,
  server `paid` from the webhook. UTMs captured on landing → sessionStorage
  → Checkout metadata.
- **Round-9 leftovers**: "Men's haircut & style" lowercase (style/styles
  are minor words now); STR extraction includes literal "Smoothing
  treatments" and "Full Natural Hair color" alongside priced Lasio/Color
  Touch (category folds into a priced variant only when the variant
  covers ≥2 distinctive tokens and ≥60% of distinctive tokens); status
  endpoint returns **422 for `site_unreadable`** (payload shape unchanged;
  pollers parse JSON regardless of HTTP status). `ENGINE_VERSION` 8 → 9.

### Env vars / Stripe setup needed (see PR comment for full list)
- Netlify: `STRIPE_SECRET_KEY` (existing), `STRIPE_WEBHOOK_SECRET`,
  `AGENTMAIL_API_KEY` (new, required for delivery email). Optional:
  `AGENTMAIL_INBOX_ID`, `STRIPE_PRICE_DEPLOY_KEEP_SETUP/_KEEP_MONTHLY/_AGENCY`
  (test-mode overrides), `DEPLOY_RATE_CHECKOUT_PER_HOUR`.
- Stripe webhook endpoint: `https://firstdeploy.ai/api/stripe/webhook`
  with events `checkout.session.completed`,
  `checkout.session.async_payment_succeeded`,
  `customer.subscription.deleted` (the existing deposit events can share
  the same endpoint/secret).

### Tests
- `npm test`: **91/91** (20 new round-10 tests: signature valid/tampered/
  wrong-secret/expired; checkout params both plans + env overrides;
  unlock idempotency — duplicate session sends no second email/capture;
  unpaid never unlocks; email-failure retry semantics; Agency account
  activation/linkage; relock via metadata and via subscription index;
  success-payload gating; AgentMail request shape; landing/headers/
  OG/forbidden-wording static assertions).
- Live deterministic rerun (v9): STR services include literal "Smoothing
  treatments" + "Full Natural Hair color", "Men's haircut & style $30+"
  lowercase; REN Water casing intact; La Piazza online-vs-phone-in
  conflict warning present; Discount Tire still `site_unreadable`.
  (Local rerun ran llm=false — no XAI key in this environment; LLM path
  is covered by fake-fetch unit tests. Preview LLM check is Daniel's.)
- Screenshots (landing hero/preview/plans + paid success at 1440 and
  390, in deploy-test-results/screenshots/): all pass, zero horizontal
  overflow at 390. Note: screenshot stubs serve the embed snippet from
  the local test server; production payloads use firstdeploy.ai.
- Blocked without credentials in this environment: no Stripe test-mode
  keys/prices visible, no `stripe` CLI, no Netlify CLI — so a real
  end-to-end paid checkout + webhook delivery could not be executed
  here. Signature verification is unit-tested; preview probes (bad
  signature → 400, checkout validation) are in the PR comment. A true
  E2E needs test-mode keys on the preview (see PR comment steps).

### Round-10 preview probes (PR branch preview, 2026-12-10)
Preview: https://6b1a0003709ed63a6e2fad76--first-deploy-ai.netlify.app/
(deploy-preview of cursor/deploy-2min-engine-beff @ 400a98c, ready).

- Landing: GET /deploy/ 200 with og:image + plan buttons; GET
  /deploy/og-deploy.png 200 image/png. Preview responses carry Netlify's
  automatic deploy-preview `X-Robots-Tag: noindex` on every path (platform
  behavior; production does not get it, and prod /deploy/ stays indexable
  via the updated site/_headers).
- Webhook: POST /api/stripe/webhook with a forged signature → 400
  "Bad signature" (verification live; STRIPE_WEBHOOK_SECRET is set on the
  preview).
- Checkout validation: bad plan → 400 bad_plan; Keep It without kit →
  400 kit_required; Keep It with unknown kit → 404 kit_not_found.
- Agency checkout: POST created a real Checkout session server-side
  (cs_live_…; the preview env currently holds the LIVE key — the URL was
  never opened, per instructions, and the unpaid session expires in 24h).
  GET /api/deploy/checkout-status read it back server-side: paid=false,
  plan=agency, accountId set. GET /api/deploy/download/:kitId with that
  unpaid session → 403 payment_required.
- Still blocked: a true paid E2E. Because the preview holds live keys,
  do NOT complete a real-card checkout against the preview. For a safe
  E2E, set Deploy-Preview-scoped test-mode values in Netlify
  (STRIPE_SECRET_KEY test key, STRIPE_PRICE_DEPLOY_* test prices,
  test-mode webhook secret for the preview endpoint) and pay with Stripe
  test card 4242…; expect kit paid=true, PostHog `paid`, delivery email.
  PR #38 was merged by Daniel at 01:17Z (round 9); round 10 ships as PR
  #39 from the same branch. Agent did not merge.

### Round 11 — Daniel's branding for PR #39 (2026-12-10)
- Landing hero is now "Always open. Even when you're closed." with the
  exact subhead "Put in your website and get an assistant that answers
  your customers' questions, day or night." Paste box sits directly
  under it; input label is "Your website address". Visible copy across
  the landing was rewritten in plain everyday words (no "URL" in
  headline copy, "small piece of code" instead of embed-snippet jargon,
  "Questions it can answer" instead of FAQs), aimed at small business
  owners. All price/plan facts unchanged.
- New logo recreated as clean SVG: navy (#0B1F4D) rounded browser window
  with three top-bar dots, bottom-left chat-bubble tail, lime (#8BE11F)
  bolt; wordmark "Deploy in" navy / "2" lime / "Minutes" electric blue
  (#1F6BFF) on line two. Assets: site/deploy/logo.svg (header lockup,
  displayed at 52px), site/deploy/favicon.svg (icon-only; used as the
  landing page favicon — the site-wide favicon on other pages was left
  untouched). Landing theme switched to white to sit the logo on white
  as briefed; no orange or rust anywhere. The success page was not
  restyled in this round.
- og-deploy.png regenerated at 1200x630 (white, logo lockup, new
  headline, subhead, firstdeploy.ai/deploy). og:title and twitter:title
  are now "Always open. Even when you're closed. | Deploy in 2 Minutes".
- Tests: 91/91, including the forbidden-wording assertions (no
  guarantee/money-back/free-trial wording, no competitor names, no
  hardcoded Stripe links) plus new headline/title/logo/no-URL-jargon
  assertions. Screenshots: landing hero/preview/plans + success at 1440
  and 390 — all pass, zero horizontal overflow at 390.
  No env vars changed (separate test-key process noted by Daniel).
  Not merged.
