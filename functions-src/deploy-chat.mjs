// POST /api/deploy/chat  { id, message, history?: [{role, content}] }  ->  { reply, mode, sources }
// Answers strictly from the stored kit. Uses the LLM when XAI_API_KEY is set,
// otherwise the deterministic grounded matcher — either way it refuses
// off-topic questions and offers to take a message when unsure.
import { getStore } from "@netlify/blobs";
import { CAPS, DeployError, answerChatDeterministic, clientIp, rateLimit } from "./deploy/shared.mjs";
import { answerWithLlm, redactSecrets, xaiConfig } from "./deploy/llm.mjs";

const JSON_H = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-robots-tag": "noindex, nofollow",
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "POST, OPTIONS",
  "access-control-allow-headers": "content-type",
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
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return errRes(400, "Missing or invalid kit id.", "bad_id");
    if (!message) return errRes(400, "Message is empty.", "empty_message");
    const history = Array.isArray(body.history) ? body.history.slice(-8) : [];

    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const perMin = Number(process.env.DEPLOY_RATE_CHAT_PER_MIN) || CAPS.chatPerIpPerMin;
    const rl = await rateLimit(kits, "chat", clientIp(req, context), perMin, 60 * 1000);
    if (!rl.ok) return errRes(429, "Too many messages — please slow down a moment.", "rate_limited");

    const kit = await kits.get(id, { type: "json" }).catch(() => null);
    if (!kit) return errRes(404, "That preview has expired or does not exist.", "kit_not_found");

    const cfg = xaiConfig();
    if (cfg.apiKey) {
      try {
        const reply = await answerWithLlm({ kit, message, history, cfg });
        return Response.json({ reply, mode: "llm", sources: [] }, { headers: JSON_H });
      } catch (e) {
        console.error(
          `deploy-chat: providers failed — grounded matcher. error=${redactSecrets(String(e?.message || e), [cfg.apiKey]).slice(0, 160)}`
        );
        // fall through to deterministic answer
      }
    }
    const { reply, sources } = answerChatDeterministic(kit, message);
    return Response.json({ reply, mode: "grounded", sources }, { headers: JSON_H });
  } catch (e) {
    if (!(e instanceof DeployError)) console.error("deploy-chat:", String(e?.message || e).slice(0, 200));
    return errRes(500, "Chat is unavailable right now.", "internal");
  }
};

export const config = { path: "/api/deploy/chat", method: ["POST", "OPTIONS"], timeout: 60 };
