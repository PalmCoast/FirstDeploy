import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  CHAT_FALLBACK_TIMEOUT_MS,
  CHAT_PRIMARY_TIMEOUT_MS,
  META_CHAT_MAX_TOKENS,
  answerWithLlm,
  answerWithProvider,
  engineFallbackEnabled,
  metaConfig,
  redactSecrets,
} from "../functions-src/deploy/llm.mjs";
import { EXAMPLE_BY_ID } from "../functions-src/deploy/examples.mjs";
import { probeFallback, runQaSlice } from "../functions-src/deploy-qa.mjs";
import { QUESTIONS, scoreReply } from "../scripts/qa-score.mjs";

const kit = {
  profile: { name: "Example", hours: ["Closed Sunday"] },
  faqs: [],
  chatWidget: { systemPrompt: "Stay on the example." },
};

function jsonReply(text) {
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: text } }] }) };
}

test("backup provider is on unless ENGINE_FALLBACK=off", () => {
  assert.equal(engineFallbackEnabled({}), true);
  assert.equal(engineFallbackEnabled({ ENGINE_FALLBACK: "off" }), false);
  assert.equal(engineFallbackEnabled({ ENGINE_FALLBACK: "ON" }), true);
  const meta = metaConfig({ META_MODEL_API_KEY: "k", META_MODEL_BASE_URL: "https://api.meta.ai/v1/" });
  assert.equal(meta.model, "muse-ember-1.1");
  assert.equal(meta.baseUrl, "https://api.meta.ai/v1");
  assert.ok(CHAT_PRIMARY_TIMEOUT_MS <= 20_000);
  assert.ok(CHAT_FALLBACK_TIMEOUT_MS <= 25_000);
  assert.ok(META_CHAT_MAX_TOKENS >= 512);
});

test("primary success does not call the backup", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return jsonReply("Closed Sunday.");
  };
  const reply = await answerWithLlm({
    kit,
    message: "hours?",
    cfg: { apiKey: "primary-secret-value", model: "grok-4.3", baseUrl: "https://api.x.ai/v1" },
    env: { META_MODEL_API_KEY: "backup-secret-value" },
    fetchImpl,
  });
  assert.equal(reply, "Closed Sunday.");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, "grok-4.3");
  assert.equal(calls[0].max_tokens, 400);
});

test("primary failure falls back and the backup request budgets for reasoning", async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const body = JSON.parse(opts.body);
    calls.push({ url, body });
    if (String(url).includes("api.x.ai")) return { ok: false, status: 503, statusText: "down", json: async () => ({ error: { message: "down" } }) };
    return jsonReply("I can take a message.");
  };
  const logs = [];
  const origErr = console.error;
  console.error = (...args) => logs.push(args.join(" "));
  try {
    const reply = await answerWithLlm({
      kit,
      message: "Can I book tomorrow?",
      cfg: { apiKey: "primary-secret-value", model: "grok-4.3", baseUrl: "https://api.x.ai/v1" },
      env: { META_MODEL_API_KEY: "backup-secret-value", ENGINE_FALLBACK: "on" },
      fetchImpl,
    });
    assert.equal(reply, "I can take a message.");
  } finally {
    console.error = origErr;
  }
  assert.equal(calls.length, 2);
  assert.match(calls[1].url, /api\.meta\.ai\/v1\/chat\/completions$/);
  assert.equal(calls[1].body.model, "muse-ember-1.1");
  assert.ok(calls[1].body.max_tokens >= 512);
  assert.match(logs.join("\n"), /provider=meta/);
  assert.equal(logs.join("\n").includes("backup-secret-value"), false);
  assert.equal(logs.join("\n").includes("primary-secret-value"), false);
});

test("primary timeout falls back; ENGINE_FALLBACK=off does not", async () => {
  const calls = [];
  const fetchImpl = (url, opts) => {
    calls.push(String(url));
    if (String(url).includes("api.x.ai")) {
      return new Promise((_, reject) => {
        opts.signal.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
      });
    }
    return jsonReply("Backup answer.");
  };
  const reply = await answerWithLlm({
    kit,
    message: "hours?",
    cfg: { apiKey: "primary-secret-value", model: "grok-4.3", baseUrl: "https://api.x.ai/v1" },
    env: { META_MODEL_API_KEY: "backup-secret-value" },
    fetchImpl,
    timeoutMs: 30,
  });
  assert.equal(reply, "Backup answer.");
  assert.equal(calls.length, 2);

  calls.length = 0;
  await assert.rejects(
    answerWithLlm({
      kit,
      message: "hours?",
      cfg: { apiKey: "primary-secret-value", model: "grok-4.3", baseUrl: "https://api.x.ai/v1" },
      env: { META_MODEL_API_KEY: "backup-secret-value", ENGINE_FALLBACK: "off" },
      fetchImpl,
      timeoutMs: 30,
    }),
    /timed out/
  );
  assert.deepEqual(calls, ["https://api.x.ai/v1/chat/completions"]);
});

test("redactSecrets strips keys and bearer tokens", () => {
  assert.equal(redactSecrets("Bearer abcdefghij broke", ["abcdefghij"]), "Bearer [redacted] broke");
});

test("example assistants are fictional and the demo handler does not email", () => {
  assert.equal(Object.keys(EXAMPLE_BY_ID).length, 6);
  for (const kit of Object.values(EXAMPLE_BY_ID)) {
    assert.match(kit.profile.tagline, /not a real/i);
    assert.match(kit.profile.contact.phone, /555/);
    assert.match(kit.profile.contact.email, /\.example$/);
  }
  const src = readFileSync(new URL("../functions-src/deploy-demo-chat.mjs", import.meta.url), "utf8");
  assert.equal(/agentmail|sendMail|mailto:|nodemailer/i.test(src), false);
  assert.equal(QUESTIONS.length >= 30, true);
});

test("qa rubric accepts a grounded hours reply and rejects a made-up price", () => {
  const hours = QUESTIONS.find((item) => item.id === "hours-sunday");
  const price = QUESTIONS.find((item) => item.id === "price-heater");
  assert.equal(scoreReply(hours, "We are closed on Sunday.").grounded, 1);
  const invented = scoreReply(price, "A water heater is $899 installed.");
  assert.equal(invented.grounded, 0);
  assert.equal(invented.noHallucination, 0);
});

test("qa slice scores one provider and the fallback probe uses the backup after a bad primary", async () => {
  const env = { META_MODEL_API_KEY: "backup-secret-value", XAI_API_KEY: "primary-secret-value" };
  const slice = await runQaSlice({
    provider: "meta",
    offset: 1,
    limit: 1,
    env,
    fetchImpl: async () => ({ ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "We are closed on Sunday." } }] }) }),
  });
  assert.equal(slice.rows.length, 1);
  assert.equal(slice.rows[0].id, "hours-sunday");
  assert.equal(slice.rows[0].grounded, 1);
  let calls = 0;
  const reply = await probeFallback({
    env,
    fetchImpl: async (url) => {
      calls += 1;
      if (String(url).includes("api.x.ai")) return { ok: false, status: 401, statusText: "no", json: async () => ({ error: { message: "no" } }) };
      return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: "Monday–Friday 8:00 a.m.–5:00 p.m." } }] }) };
    },
  });
  assert.equal(calls, 2);
  assert.equal(reply.ok, true);
  assert.match(reply.reply, /Monday/);
});

test("answerWithProvider talks to one provider", async () => {
  let seen = null;
  const fetchImpl = async (url, opts) => {
    seen = { url: String(url), body: JSON.parse(opts.body) };
    return jsonReply("Monday–Friday 8:00 a.m.–5:00 p.m.");
  };
  const out = await answerWithProvider({
    provider: "meta",
    kit,
    message: "hours?",
    env: { META_MODEL_API_KEY: "backup-secret-value" },
    fetchImpl,
  });
  assert.equal(out.provider, "meta");
  assert.equal(seen.body.model, "muse-ember-1.1");
  assert.equal(out.reply.includes("Monday"), true);
});
