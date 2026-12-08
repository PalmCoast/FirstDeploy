# First Deploy (firstdeploy.ai)

Netlify site `first-deploy-ai`, built from this repo (main) since 2026-12-08.

- `site/` – published static files, including `_redirects` and `_headers`.
- `functions/` – `go` (/go/:name), `stripe-webhook` (/api/stripe/webhook), `go-stats` (/go-stats).
- `edge-functions/analytics-filter.ts` – bot/analytics filter.

Before this repo took over, the site was deployed by API; the last API deploy was `6b16cae3eeef60831ed7ebea` (rollback target).
