// First-party click-tracking map: /go/<name> -> exact Stripe Payment Link URL.
// Keep URLs byte-identical to what the site linked before; only tracking
// params (client_reference_id + utm_*) are appended at redirect time.
export const LINKS = {
  // consult.html ledger
  "consult-30": "https://buy.stripe.com/fZufZh92Qf9p5eB2XU2ZO1h", // AI Consult — 30 minutes, $75
  "consult-60": "https://buy.stripe.com/eVq9ATbaY6CT6iF7ea2ZO1g", // AI Consult — 1 hour, $150
  "consult-pack": "https://buy.stripe.com/7sY9ATenabXd7mJ7ea2ZO1i", // AI Consult — 10-hour pack deposit, $625
  // 2026-10-20 reprice: $500 setup ($250 deposit + $250 at go-live), then $100/mo.
  // Old $1,750 plink_1ULRcl... and $875 plink_1ULPTD... left active, no longer linked.
  "start": "https://buy.stripe.com/cNi7sL92QbXdbCZ5622ZO1H", // $500 pay in full, plink_1USjWVFJWYd4pYuxz27Eg2Vc
  "deposit": "https://buy.stripe.com/4gMaEX4MA1izdL77ea2ZO1G", // $250 deposit, plink_1USjWQFJWYd4pYuxG85Ssduj
  "founding": "https://buy.stripe.com/aFaaEXgvie5lePbaqm2ZO1K", // $250 setup + $100/mo, plink_1UX0nfFJWYd4pYuxUyMst3Ph
  "monthly": "https://buy.stripe.com/00wdR91Ao1izdL70PM2ZO1I", // $100/mo, plink_1USjWXFJWYd4pYux4S2JPqcg
  "freight2500": "https://buy.stripe.com/5kQaEX1Ao4uL22p9mi2ZO1U", // Freight Ops AI agent proof, $2,500, plink_1UdHNBFJWYd4pYuxM4PVXhPX
  "first-workflow": "https://buy.stripe.com/9B66oH2Es4uL6iF5622ZO1C" // First Workflow, $97, plink_1UPM1bFJWYd4pYuxVczkIlXW
};

// Old names that should now land on another link (logged under the new name).
// /go/setup used to be the $5,000 "AI Deployment Sprint" link; it now goes to the main offer.
export const ALIASES = {
  "setup": "start"
};
