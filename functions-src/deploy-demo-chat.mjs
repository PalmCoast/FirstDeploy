// POST /api/deploy/demo-chat  { id, message, history }
// Answers from a built-in example profile. Does not store the message,
// send email, or contact anyone. Same assistant path as live chat, including
// the backup provider when ENGINE_FALLBACK is not off.
import { getStore } from "@netlify/blobs";
import { CAPS, answerChatDeterministic, clientIp, rateLimit } from "./deploy/shared.mjs";
import { answerWithLlm, redactSecrets, xaiConfig } from "./deploy/llm.mjs";
import { EXAMPLE_BY_ID } from "./deploy/examples.mjs";

const JSON_H = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-robots-tag": "noindex, nofollow",
};

const errRes = (status, message, code) =>
  new Response(JSON.stringify({ error: message, code }), { status, headers: JSON_H });

export default async (req, context) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: JSON_H });
  try {
    if (req.method !== "POST") return errRes(405, "Method not allowed.", "method");
    const bodyText = await req.text();
    if (bodyText.length > 16_384) return errRes(413, "Request too large.", "body_too_large");
    let body;
    try {
      body = JSON.parse(bodyText || "{}");
    } catch {
      return errRes(400, "Request body must be JSON.", "bad_json");
    }
    const id = String(body.id || "");
    const message = String(body.message || "").trim().slice(0, 1000);
    if (!EXAMPLE_BY_ID[id]) return errRes(404, "Unknown example.", "not_found");
    if (!message) return errRes(400, "Message is empty.", "empty_message");
    const history = Array.isArray(body.history) ? body.history.slice(-8) : [];
    const kit = EXAMPLE_BY_ID[id];

    try {
      const kits = getStore({ name: "deploy-kits", consistency: "strong" });
      const perMin = Number(process.env.DEPLOY_RATE_CHAT_PER_MIN) || CAPS.chatPerIpPerMin;
      const rl = await rateLimit(kits, "demo-chat", clientIp(req, context), perMin, 60 * 1000);
      if (!rl.ok) return errRes(429, "Too many messages — please slow down a moment.", "rate_limited");
    } catch (e) {
      console.error(`demo-chat: rate limit unavailable error=${redactSecrets(e?.message || e).slice(0, 120)}`);
    }

    const cfg = xaiConfig();
    if (cfg.apiKey) {
      try {
        const reply = await answerWithLlm({ kit, message, history, cfg });
        return Response.json({ reply, mode: "llm", sources: [] }, { headers: JSON_H });
      } catch (e) {
        console.error(
          `demo-chat: providers failed — grounded matcher. error=${redactSecrets(String(e?.message || e), [cfg.apiKey]).slice(0, 160)}`
        );
      }
    }
    const { reply, sources } = answerChatDeterministic(kit, message);
    return Response.json({ reply, mode: "grounded", sources }, { headers: JSON_H });
  } catch (e) {
    console.error("demo-chat:", redactSecrets(String(e?.message || e)).slice(0, 200));
    return errRes(500, "Chat is unavailable right now.", "internal");
  }
};

export const config = { path: "/api/deploy/demo-chat", method: ["POST", "OPTIONS"], timeout: 60 };
