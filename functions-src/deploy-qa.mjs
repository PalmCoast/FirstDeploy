// POST /api/deploy/qa-slice
// Test-only. Runs a few assistant questions on this deploy, where the provider
// keys exist. Requires header x-deploy-test to match DEPLOY_TEST_TOKEN.
// Missing or wrong token is a 404. Nothing here is linked from a page.
// Body: { provider: "meta"|"xai", offset, limit } or { probe: "fallback" }.
import { EXAMPLE_BY_ID } from "./deploy/examples.mjs";
import { answerWithLlm, answerWithProvider, redactSecrets } from "./deploy/llm.mjs";
import { QUESTIONS, scoreReply, summarize } from "../scripts/qa-score.mjs";

const JSON_H = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-robots-tag": "noindex, nofollow",
};

function readToken() {
  try {
    if (typeof Netlify !== "undefined" && typeof Netlify.env?.get === "function") {
      const value = Netlify.env.get("DEPLOY_TEST_TOKEN");
      if (value) return String(value);
    }
  } catch {
    // process.env is set for Functions.
  }
  return process.env.DEPLOY_TEST_TOKEN || "";
}

function safeError(error, secrets) {
  return redactSecrets(String(error?.message || error), secrets).replace(/\s+/g, " ").slice(0, 180);
}

export async function runQaSlice({ provider, offset = 0, limit = 1, fetchImpl, env = process.env }) {
  if (provider !== "xai" && provider !== "meta") throw new Error("unknown provider");
  const start = Math.max(0, Number(offset) || 0);
  const count = Math.min(2, Math.max(1, Number(limit) || 1));
  const kit = EXAMPLE_BY_ID.plumber;
  const slice = QUESTIONS.slice(start, start + count);
  const rows = [];
  for (const question of slice) {
    const started = Date.now();
    try {
      const out = await answerWithProvider({ provider, kit, message: question.q, history: [], fetchImpl, env });
      rows.push({
        ...scoreReply(question, out.reply),
        model: out.model,
        latencyMs: out.latencyMs,
        error: null,
      });
    } catch (error) {
      rows.push({
        ...scoreReply(question, ""),
        provider,
        model: null,
        latencyMs: Date.now() - started,
        error: safeError(error, []),
      });
    }
  }
  return { provider, offset: start, count: slice.length, total: QUESTIONS.length, rows, summary: summarize(rows) };
}

export async function probeFallback({ fetchImpl, env = process.env } = {}) {
  const kit = EXAMPLE_BY_ID.plumber;
  const reply = await answerWithLlm({
    kit,
    message: "What are your hours?",
    cfg: { apiKey: "invalid-primary-key", model: "grok-4.3", baseUrl: "https://api.x.ai/v1" },
    timeoutMs: 5000,
    fetchImpl,
    env,
  });
  return { ok: String(reply || "").length > 0, reply: String(reply || "").slice(0, 500) };
}

export default async (req) => {
  if (req.method !== "POST") return new Response(null, { status: 404, headers: JSON_H });
  const expected = readToken();
  const sent = req.headers.get("x-deploy-test") || "";
  if (!expected || sent !== expected) return new Response(null, { status: 404, headers: JSON_H });
  let body;
  try {
    body = JSON.parse(await req.text());
  } catch {
    return Response.json({ error: "bad_json" }, { status: 400, headers: JSON_H });
  }
  try {
    if (body.probe === "fallback") {
      const result = await probeFallback();
      return Response.json(result, { headers: JSON_H });
    }
    const result = await runQaSlice({ provider: body.provider, offset: body.offset, limit: body.limit });
    return Response.json(result, { headers: JSON_H });
  } catch (error) {
    return Response.json({ error: safeError(error, [expected]) }, { status: 502, headers: JSON_H });
  }
};

export const config = { path: "/api/deploy/qa-slice", method: ["POST"], timeout: 60 };
