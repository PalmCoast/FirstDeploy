// xAI (OpenAI-compatible) calls for the deploy engine.
// Configuration (Netlify env vars, never hardcode):
//   XAI_API_KEY   required for LLM generation/chat; without it the engine
//                 falls back to the deterministic extractor + grounded chat.
//   XAI_MODEL     optional, default "grok-4.3". (The previous default,
//                 "grok-4.1-fast-non-reasoning", returns 404 at xAI — verified
//                 live on the deploy preview, Dec 2026.)
//   XAI_GENERATE_MODEL  optional model for kit generation only (chat keeps
//                 XAI_MODEL). Set a faster non-reasoning model here to cut
//                 generation latency; defaults to XAI_MODEL. Generation has
//                 a hard 45s timeout — on expiry the caller falls back to the
//                 deterministic kit with a loud log.
//   XAI_BASE_URL  optional, default "https://api.x.ai/v1".
// Keys are never logged. Any failure throws; callers log loudly (console.error)
// and fall back to the deterministic kit/chat.

export const DEFAULT_XAI_MODEL = "grok-4.3";
export const DEFAULT_XAI_BASE = "https://api.x.ai/v1";

export function xaiConfig(env = process.env) {
  const model = env.XAI_MODEL || DEFAULT_XAI_MODEL;
  return {
    apiKey: env.XAI_API_KEY || "",
    model,
    generateModel: env.XAI_GENERATE_MODEL || model,
    baseUrl: (env.XAI_BASE_URL || DEFAULT_XAI_BASE).replace(/\/$/, ""),
  };
}

async function xaiChat({ apiKey, baseUrl, model, messages, maxTokens = 2600, timeoutMs = 60_000, fetchImpl = fetch }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        max_tokens: maxTokens,
        response_format: { type: "json_object" },
      }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`xAI ${res.status}: ${String(body?.error?.message || res.statusText || "error").slice(0, 160)}`);
    return { content: body?.choices?.[0]?.message?.content || "", usage: body?.usage || null };
  } catch (e) {
    if (ctrl.signal.aborted) throw new Error(`xAI request timed out after ${timeoutMs}ms`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function parseJsonObject(text) {
  const cleaned = String(text || "")
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();
  try {
    return JSON.parse(cleaned);
  } catch {}
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start >= 0 && end > start) return JSON.parse(cleaned.slice(start, end + 1));
  throw new Error("LLM response was not valid JSON");
}

const KIT_SCHEMA_HINT = `Return ONLY a JSON object with this shape:
{
  "profile": {
    "name": string|null,
    "tagline": string|null,
    "whatTheySell": string|null,
    "services": string[],
    "hours": string[],
    "location": {"city": string|null, "region": string|null, "country": string|null},
    "contact": {"phone": string|null, "email": string|null, "contactPage": string|null},
    "tone": string[]
  },
  "voiceAgent": {"systemPrompt": string, "greeting": string, "callHandlingRules": {"takeMessage": string, "bookingRequest": string, "escalateToHuman": string, "offTopic": string}},
  "chatWidget": {"systemPrompt": string, "scope": string},
  "faqs": [{"q": string, "a": string, "sourceUrl": string}],
  "demoQuestions": [string, string, string]
}`;

/**
 * Ask the LLM to turn crawled pages into a kit. The result is UNSANITIZED:
 * callers must pass it through groundKit() before storing or serving.
 */
export const GENERATE_TIMEOUT_MS = 45_000;

export async function generateKitWithLlm({ facts, pages, cfg, fetchImpl = fetch, timeoutMs = GENERATE_TIMEOUT_MS }) {
  if (!cfg?.apiKey) throw new Error("XAI_API_KEY not set");
  const model = cfg.generateModel || cfg.model;
  const pageText = pages
    .map((p, i) => `--- PAGE ${i + 1}: ${p.url} ---\nTitle: ${p.title}\nHeadings: ${(p.headings || []).join("; ")}\n${p.dataText ? `Embedded page data (JSON/meta from the HTML source): ${p.dataText.slice(0, 400)}\n` : ""}${(p.text || "").slice(0, 2000)}`)
    .join("\n\n")
    .slice(0, 9_000);
  const system = `You build an "AI employee kit" for a small business from ONLY the website text provided.
Rules:
- NEVER invent facts. If something (address, hours, prices, phone) is not in the text, use null / omit it. Guessing is a failure.
- Business name: use the name exactly as it appears in the text. Never expand, guess, or reconstruct a name from the domain/URL. If no name appears in the text, profile.name must be null.
- POLICIES: never state a business policy that is not explicitly in the text — nothing about booking or appointments ("we don't book appointments", "walk-ins only", "by appointment only"), cancellations, refunds, or payment methods. When in doubt, the script should offer to take a booking request or a message for the team instead.
- BOOKING RULE: never write any booking/appointment/reservation method or rule yourself, and set callHandlingRules.bookingRequest to an empty string. The server builds that rule deterministically from the site text (an explicit booking method if the site states one, otherwise a fixed neutral line) and removes any negative booking claim that is not on the site.
- Location is city/region level only: never include a street address.
- profile.services: at most 8 real product/service names, preferring product pages, nav-menu product categories, and any structured Product/Service data in the text. Never use headings phrased as sentences or questions, about/story headings, support/help/guide/manual or installation-guide titles, or spec-table rows.
- FAQs: produce 5-8 concise question/answer pairs (1-2 sentence answers), each answer grounded in the text, each with sourceUrl set to the exact page URL it came from. If the text cannot support 5, produce fewer — never pad with invented answers. Answers must be substantive: never just repeat the tagline or a heading, never start with meta prefixes like "From our website:", and never duplicate another answer.
- Never leave template placeholders (like [Name], {name}, or <agent>) anywhere in the output.
- voiceAgent.systemPrompt: a prompt for a phone voice agent for this business, in the business's tone, including a greeting. The server appends mandatory call-handling rules, so focus on identity, offers, and tone.
- chatWidget.systemPrompt: same idea for a website chat widget.
- demoQuestions: exactly 3 questions a website visitor would plausibly ask, answerable from the text.
${KIT_SCHEMA_HINT}
Return only JSON.`;
  const user = `Deterministic facts already extracted from the site (trust these; refine wording only):
${JSON.stringify(facts, null, 2)}

Website text:
${pageText}`;
  const { content, usage } = await xaiChat({
    ...cfg,
    model,
    timeoutMs,
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
    maxTokens: 2000,
    fetchImpl,
  });
  const kit = parseJsonObject(content);
  kit.grounding = { llmUsed: true, model, usage };
  return kit;
}

/** Grounded chat reply via LLM. The kit prompt itself carries the grounding rules. */
export async function answerWithLlm({ kit, message, history = [], cfg, fetchImpl = fetch }) {
  if (!cfg?.apiKey) throw new Error("XAI_API_KEY not set");
  const system = `${kit.chatWidget?.systemPrompt || "You are a helpful website assistant."}

Business facts (JSON):
${JSON.stringify(kit.profile || {})}

FAQs:
${(kit.faqs || []).map((f) => `Q: ${f.q}\nA: ${f.a}`).join("\n")}

Answer in at most 3 short sentences. If the brief does not contain the answer, say so and offer to take a message.`;
  const messages = [
    { role: "system", content: system },
    ...history.slice(-8).map((h) => ({ role: h.role === "assistant" ? "assistant" : "user", content: String(h.content || "").slice(0, 1000) })),
    { role: "user", content: String(message).slice(0, 1000) },
  ];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45_000);
  try {
    const res = await fetchImpl(`${cfg.baseUrl}/chat/completions`, {
      method: "POST",
      signal: ctrl.signal,
      headers: { authorization: `Bearer ${cfg.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ model: cfg.model, messages, temperature: 0.2, max_tokens: 400 }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`xAI ${res.status}`);
    const reply = String(body?.choices?.[0]?.message?.content || "").trim();
    if (!reply) throw new Error("empty LLM reply");
    return reply;
  } finally {
    clearTimeout(timer);
  }
}
