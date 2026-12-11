# Rodie's Place — static site (demo)

Fast static replacement site for Rodie's Place, 5115 N Oceanshore Blvd,
Palm Coast, FL 32137. Built from the restaurant's current public site at
[rodiesplace.com](https://rodiesplace.com/) (formerly on SpotHopper).

**Status: demo only — do not index yet.** Every page has
`<meta name="robots" content="noindex">` and `robots.txt` disallows all
crawlers. See "Flipping to indexable" below. Do not switch DNS / point this
site at the live domain until the owner approves.

## ⚠️ Hours conflict — owner to confirm

- The current food-menu page says lunch is served "7:30 am - 2 pm
  weekdays, 7:30 - 4 pm weekends" —
  <https://rodiesplace.com/palm-coast-rodie-s-place-food-menu>
- The current homepage (and most other listings) say **Thursday - Monday
  7:30am - 2:00pm, closed Tuesday & Wednesday**.

This site uses **7:30 AM - 2:00 PM Thu-Mon, closed Tue/Wed everywhere**.
**Owner: please confirm the weekend closing time.** If weekends really run
to 4 PM, update `content.json` → `hours` (Sat/Sun `closes`), the JSON-LD
`openingHoursSpecification` in `src/index.html`/`src/visit.html`, and the
hours summary in footers, then rebuild.

Some third-party listings also show old dinner hours. Those were not used —
the owner's own homepage hours above were followed.

## Quick start

```bash
cd apps/rodies-place
npm run build        # node build.mjs — src/ -> dist/, injects menu/specials/hours, validates
npm run serve        # serves dist/ at http://localhost:4173 (python3)
```

Deploy folder: **`apps/rodies-place/dist/`** (generated, git-ignored).
Build locally with Node >= 18; no dependencies to install.

In Netlify, set the project base directory to `apps/rodies-place` and use
the included `netlify.toml` (`publish = "dist"`,
`command = "node build.mjs"`). The repo-root `netlify.toml` for
firstdeploy.ai is unchanged.

## Editing content fast

Edit **`content.json`** — it is the source for hours (Visit page list),
daily specials (home page), and the full menu (menu page):

- `menuGroups[].sections[].items[]` — name, price (exactly as published),
  description. Prices are strings like `"$21.00"` so cup/bowl pricing such
  as `"$7.00/Cup $10.00/Bowl"` stays as shown on the current site.
- `specials[]` — currently Soup du Jour and Quiche Du Jour, both taken
  from the published menu. Replace/add entries here as specials change.
- `hours[]`, `hoursSummary`, `phoneDisplay`, `address`, `stripeDepositUrl`,
  `parkingNote`, `todos`.

Then run `npm run build`. The build injects the menu into `dist/menu.html`,
specials into `dist/index.html`, and the hours list into `dist/visit.html`,
and validates that every menu name/price, the JSON-LD, OG/Twitter cards,
noindex demo markers, favicon/og files, and the Netlify form are present.

Note: hours text in headers/footers and JSON-LD in `src/*.html` mirrors
`content.json` by hand — keep them in sync when hours change (see the
weekend-hours note above).

## What could not be confirmed (TODOs left in the site/repo)

Nothing below was invented:

1. **Weekend closing time** — see conflict above. Site uses 2:00 PM.
2. **Drink prices** — the current drinks page
   (<https://rodiesplace.com/palm-coast-rodie-s-place-drink-menu>) lists
   fresh-brewed coffee and tea, Pepsi products, wine and beer, Bloody
   Mary's and Mimosas, but no prices. The menu page shows a clearly marked
   TODO instead of prices.
3. **Parking wording** — reviews mention parking around the A1A easement.
   The Visit page has a visible, clearly marked TODO parking note for the
   owner to confirm exact wording before launch. `content.json` →
   `parkingNote` holds the same TODO.
4. **Stripe deposit link** — placeholder only. The catering page has a
   disabled "Deposit link coming soon" button with an HTML comment. When
   the owner provides a real Stripe payment link, set
   `stripeDepositUrl` in `content.json` and rebuild — the build rewires
   the button to that URL and relabels it "Pay a deposit". Never invent a
   URL here.
5. **Specials beyond soup/quiche** — no other specials are published, so
   none are shown. `specials` in `content.json` is ready to edit.
6. **Price range / geo coordinates** — omitted from JSON-LD rather than
   guessed. Add `priceRange` only if the owner confirms it.
7. **Canonical domain** — meta/OG/JSON-LD/sitemap URLs use
   `https://rodiesplace.com/` (the current domain). Confirm these are the
   final URLs when DNS switches.

## Flipping to indexable (after owner approval + DNS switch)

1. Remove `<meta name="robots" content="noindex">` from every file in
   `src/` (`index.html`, `menu.html`, `catering.html`, `visit.html`,
   `thank-you.html`, `404.html`).
2. Change `src/robots.txt` to allow crawling, for example:
   ```
   User-agent: *
   Allow: /
   ```
   (Keep or remove the sitemap line consistently with `sitemap.xml`.)
3. Confirm canonical/OG/sitemap URLs still match the live domain.
4. Rebuild (`npm run build`) and redeploy. The build currently *requires*
   noindex + Disallow — remove/adjust those two checks in `build.mjs`
   when you flip, or the build will fail by design.

## Catering form (Netlify Forms)

`catering.html` is a plain static form
(`name="catering-party-inquiry"`, `data-netlify="true"`, honeypot,
`action="/thank-you"` → `thank-you.html`). After creating the Netlify site:

1. Enable form detection (Site → Forms) and redeploy once so Netlify
   registers the form from the static HTML.
2. Set submission notifications (email recipient must confirm if outside
   the team). Field `email` becomes the reply-to.
3. The Stripe deposit button stays disabled until `stripeDepositUrl` is set.

## Content sources (copied from the current public site)

- Homepage: <https://rodiesplace.com/> — welcome/about text, catering and
  groups & parties wording, call-in ordering note, Google reviews (Luisa D.,
  Michael P., John K. — shortened with ellipses on the home page only;
  full text in `content.json`), address, hours, phone (386) 283-4647,
  email rodie4@gmail.com, Facebook/Instagram links, directions place ID.
- Food menu: <https://rodiesplace.com/palm-coast-rodie-s-place-food-menu>
  — all sections, item names, descriptions and prices in `content.json`.
  Two spacing artifacts from the source HTML (`&grilled`, `&onion`) were
  normalized to `& grilled` / `& onion`; "Choose I Cheese" was rendered as
  "Choose 1 Cheese". The lunch note on this site omits the menu page's
  weekend 4 PM claim (see conflict above).
- Drink menu: <https://rodiesplace.com/palm-coast-rodie-s-place-drink-menu>
  — drink list only, no prices published (see TODOs).
- Owners/opening: Randy Odom and Kim Odom, opened July 2019 — per
  Daytona Beach News-Journal profile (opened July 4, 2019) and Nextdoor
  listing ("started this restaurant in July 2019"); Kim & Randy Odom
  identified as owners by Observer Local News (Nov 13, 2026).

## Photos reused (from rodiesplace.com / its SpotHopper CDN)

All images are the restaurant's own site photos, resized/compressed for
speed. Reproduce or audit with `scripts/fetch-and-optimize-images.py`.

| Used as | Source URL |
| --- | --- |
| Home hero (exterior) | https://static.spotapps.co/website_images/ab_websites/277720_website_v1/video_poster.jpg |
| OG share image base (`og.png`, 1200x630 with added name/phone band) | https://static.spotapps.co/website_images/ab_websites/277720_website_v1/social.jpg |
| Logo + favicons / apple-touch-icon (derived from logo) | https://static.spotapps.co/website_images/ab_websites/277720_website_v1/logo.png |
| Catering photo | https://static.spotapps.co/website_images/ab_websites/277720_website_v1/catering_r.jpg |
| Gallery: pancakes | https://static.spotapps.co/spots/64/a511d69d364861bd642b8757cede7f/full |
| Gallery: sweet & crunchy French toast | https://static.spotapps.co/spots/af/0413da63064613a5d1fe0ab038fd2b/full |
| Gallery: sausage gravy & biscuits plate | https://static.spotapps.co/spots/46/de768d0f754924834defaf7b2f8375/full |
| Gallery: shrimp & grits | https://static.spotapps.co/spots/2a/432c1603bd4fc6944c195a089a19c8/full |
| Gallery/home: Cuban sandwich (also matches OG close-up) | https://static.spotapps.co/spots/b6/1fb947278547879cebda07e152a43d/full |
| Gallery: corned beef hash & eggs | https://static.spotapps.co/spots/da/8339c1d18c40ff9760a15878da27c7/full |
| Gallery: quiche | https://static.spotapps.co/spots/d7/4bd04f84324f1a9f438c02748dd274/full |
| Gallery: signature foil dog | https://static.spotapps.co/spots/d0/43280810c7407c99ac2b4cf9453879/full |

Gallery files are also present in `src/images/gallery/` even if only some
are placed on the home page, ready for a fuller gallery later.

## Structure

```
apps/rodies-place/
  content.json          # hours, specials, menu, contact, TODOs (edit me)
  build.mjs             # src/ -> dist/ + validation (node, no deps)
  netlify.toml          # publish dist, command node build.mjs
  scripts/              # image provenance / optimization helper
  src/
    index.html menu.html catering.html visit.html thank-you.html 404.html
    css/styles.css js/main.js
    images/ (hero, catering, gallery, logo)
    og.png favicon.* apple-touch-icon.png
    robots.txt sitemap.xml _headers
```
