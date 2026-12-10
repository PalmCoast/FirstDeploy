// Shared labels for kit field keys. Used by the preview page (server) and
// the /deploy/ landing card (browser). Never show a dotted key to a buyer.

export const FIELD_LABELS = {
  "profile.hours": "opening hours",
  "profile.phone": "phone number",
  "profile.contact.phone": "phone number",
  "profile.email": "email address",
  "profile.contact.email": "email address",
  "profile.address": "street address",
  "profile.location": "location",
  "profile.location.city": "city",
  "profile.location.region": "region",
  "profile.location.country": "country",
  "profile.services": "services",
  "profile.whatTheySell": "what you sell",
  "profile.name": "business name",
  "profile.tone": "the way you talk to customers",
  "profile.pricing": "prices",
  "profile.prices": "prices",
  "profile.booking": "how to book",
  "profile.policies": "policies",
  "profile.tagline": "tagline",
  "profile.contact": "contact details",
  "profile.contact.contactPage": "contact page",
};

export function fieldLabel(key) {
  const raw = String(key || "").trim();
  if (!raw) return "";
  if (Object.prototype.hasOwnProperty.call(FIELD_LABELS, raw)) return FIELD_LABELS[raw];
  const noPrefix = raw.replace(/^profile\./, "");
  const aliased = FIELD_LABELS[`profile.${noPrefix}`];
  if (aliased) return aliased;
  return noPrefix
    .replace(/[._]/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Buyer-facing unknowns line. Empty string when there is nothing missing. */
export function formatUnknowns(keys) {
  const labels = [];
  const seen = new Set();
  for (const key of keys || []) {
    const label = fieldLabel(key);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    labels.push(label);
  }
  if (!labels.length) return "";
  return `Not found on your site (we never guess): ${labels.join(", ")}`;
}
