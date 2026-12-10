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
