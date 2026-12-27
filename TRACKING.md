# Tracking — firstdeploy.ai attribution

Analytics: PostHog (US cloud, project 598301), loaded via `site/assets/ph.js`
(public `phc_` project token in browser code; send-only). PagePulse remains on
the homepage for Web Vitals; PostHog is the attribution source of truth.

Every public page loads `ph.js` (except the noindex transactional stubs noted
below). Internal/QA traffic is suppressed before init: the edge filter sets
`window.__PH_SKIP` / `ah_noanalytics=1`, and webdriver/headless browsers never
send events. That opt-out is unchanged.

## Events

| Event | Where it fires | Key properties |
| --- | --- | --- |
| `$pageview` | Automatic on every page (`capture_pageview: true`) | `utm_source/medium/campaign/term/content` from the landing URL, `$referrer`, `site` (hostname), `audit`, `paid_search` (session prop, set from `gclid`/`gbraid`/`wbraid` or `utm_medium=cpc`) |
| `page_engaged_15s` | 15s after load, page still visible | `page` |
| `cta_click` | Any `data-ph-cta` link, `/go/*`, buy.stripe.com, whop.com, Calendly, `mailto:`, `tel:` | `kind` (checkout/booking/call/nav/prototype), `cta`, `from`, `label`, `href`, `page`, link `utm_*` |
| `buy_click` | Every buy CTA: Stripe Payment Links (including the five `/offers/` products), `/go/*` buy slugs, remaining Whop kit links, and the /deploy plan buttons | `product`, `price` + `price_currency: USD` (when the product is priced in code), `page`, `utm_source/medium/campaign/content`, `href` (no query string) |
| `go_click` / `triage_click` | Client-side on same-site `/go/*`, `/triage`, `/send-your-bill` links (`ph.js` intent handler) | `cta`, `slug`, `from`, `source: "client"`, `click_id`, `page` (server `/go` capture carries `source: "server"` + same `click_id` for dedupe) |
| `go_click` / `triage_click` (server, stitched) | Server `/go` handler when the click carried `ph_did`/`ph_sid` (appended by `ph.js` at click time; cookie `ph_stitch` still works as fallback) | `distinct_id` = `ph_did`, `$session_id` = `ph_sid`, `via: "client_stitched"`, `id_source: "ph_did_param"`, plus the existing slug/from/gate props. The ids are never forwarded into the Stripe/calendar destination |
| `go_scanner_hit` (server) | Server `/go` handler, only when no distinct_id is present (no `ph_did`, no stitch/PostHog cookie) and the UA matches `Lightpanda|HeadlessChrome|python-requests|curl|Go-http|node-fetch` (`reason: "scanner_ua"`) or one IP hits 3+ different `/go` slugs within 30s (`reason: "slug_velocity"`, best-effort in-memory per isolate) | `slug`, `ua`, `reason` (+ standard server envelope). No `go_click`/`triage_click` is captured for these hits; the response (status + destination) is unchanged |
| `preview_generated` | /deploy, when a preview kit renders | `kit_id`, `page: "/deploy/"`, `faqs_count`, `services_count` |
| `demo_question_click` | /deploy demo-question buttons | `kit_id`, `page`, `question_index` |
| `checkout_started` | /deploy plan buttons, after the preview-first guard passes, before the Stripe session request | `plan`, `product`, `price`, `price_monthly`, `price_currency`, `kit_id`, `page`, landing `utm_*` (also stored server-side as `ph_distinct_id` metadata on the Checkout Session) |
| `purchase` | `/thanks`, `/workflow/thanks`, `/consult/thanks`, `/deploy/success` with a Stripe `session_id`, once per id | `session_id`, `livemode`, `offer` |
| `paid` (server) | Stripe webhook unlock (`functions-src/deploy/commerce.mjs`) | `plan`, `kit_id`, `page: "/deploy/"`, checkout `utm_*`, distinct id = Stripe customer or stored `ph_distinct_id` |

## How buy_click is wired (no double-firing)

- Pages that load `site/assets/buy-link-helper.js` get `buy_click` from the
  helper. The helper also owns URL decoration there: it appends
  `client_reference_id` + standard UTMs to Stripe/known Payment Link URLs
  before navigation. Payment Link URLs in HTML are never edited by hand.
- Pages without the helper (`/offers/` Stripe Payment Link pages, long-tail guides) get
  `buy_click` from the `ph.js` click handler instead — it checks
  `window.AtlasBuyLink` and stays silent when the helper is present.
- Offer Payment Links already carry `utm_source/medium/campaign` in their hrefs and
  are never rewritten; the handler only reads those params into event props.
  `ph.js` maps each offer Payment Link id to the same product slug and USD
  price used before the checkout host change.
- /deploy plan buttons fire `buy_click` via `site/assets/deploy-buy.js`
  (`captureBuyClick`) with `product` (`deploy_keep_it` / `deploy_agency`),
  `price` (49 setup / 199), `price_monthly` (29 / 199), landing UTMs kept in
  session storage from the first /deploy visit.

Known prices for `buy_click.price` (USD): audit150 $150, pack1250/deploy1250
$1250, concierge2000 $2000, freight2500/sprint $2500, retainer $3500, and the
fixed-price offers $199 / $149 / $499 / $299 / $29 (matching each offer page's
Product JSON-LD). Unknown products omit `price` instead of guessing.

UTMs: landing UTMs ride the PostHog `$pageview` automatically, are stored
for the /deploy checkout POST, and are stamped into Stripe metadata
(`utm_source/medium/campaign`) by the checkout handler.

## Verify a click end-to-end

1. Open any page with `?utm_source=qa&utm_medium=page&utm_campaign=dec15`.
2. PostHog → project 598301 → Activity: `$pageview` should carry those UTMs.
3. Click any buy button: expect `cta_click` + `buy_click` with the same
   `utm_*`, the current `page`, and a priced `product` where known.
4. On /deploy: submit a site URL → `preview_generated`; click a demo
   question → `demo_question_click`; click "Keep it live" →
   `buy_click` then `checkout_started` before Stripe opens.

Transactional pages without PostHog: `/__forms.html` (form-detection stub),
`/deposit/error/` (legacy). `/deploy/success/` loads `ph.js` so its
`purchase` event fires like the other thanks pages.

IndexNow: the key file `site/7c713d093d57193f6ea7733117056952.txt` is served
at the site root. `scripts/indexnow.sh` pings changed URLs by hand after a
production deploy — it is intentionally not run by the build or this PR.
