# First Deploy (firstdeploy.ai)

Netlify site `first-deploy-ai`, built from this repo (main) since 2026-12-08.

- `site/` – published static files, including `_redirects` and `_headers`.
- `functions/` – `go` (/go/:name), `stripe-webhook` (/api/stripe/webhook), `go-stats` (/go-stats).
- `edge-functions/analytics-filter.ts` – bot/analytics filter.

Before this repo took over, the site was deployed by API; the last API deploy was `6b16cae3eeef60831ed7ebea` (rollback target).

## Brand routing

- `firstdeploy.ai/` and `/triage/` are First Deploy’s owner-run small-business prototype path. The current prototype API and booking fallback remain in place.
- `firstdeploy.ai/consult` is the enterprise handoff to AgentHive Inc (AI FinOps, Agent Reliability & Fractional AI Operations). It uses the existing `/go/triage` calendar and AgentHive email, independent of the corporate site's assessment launch.
- Deploy First Deploy with the `/consult` fallback as-is. Before pointing any CTA to `agenthiveinc.com/assessment`, publish the corporate assessment first and verify the live route and intended intake end to end. Keep `/consult` accessible for legacy links.
- Retainer cancellation terms are unresolved in legacy copy: the previous homepage and `/consult` said “month to month after the first 3 months,” some guides say “month to month,” and `/fractional-ai-operator-vs-hiring/` says “after the first 30 days.” The updated handoff makes no cancellation or initial-term claim; terms, contracts and checkout were not changed.
