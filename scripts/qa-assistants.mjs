// Runs the fixed visitor questions against each assistant provider and writes
// qa-reports/assistants.md and qa-reports/assistants.json.
//   node scripts/qa-assistants.mjs
// Keys come from the environment only (XAI_API_KEY, META_MODEL_API_KEY).
// A masked secret (containing *) is treated as unavailable and is not sent.
import { mkdirSync, writeFileSync } from "node:fs";
import { EXAMPLE_BY_ID } from "../functions-src/deploy/examples.mjs";
import { answerWithProvider } from "../functions-src/deploy/llm.mjs";
import { QUESTIONS, scoreReply, summarize } from "./qa-score.mjs";

const kit = EXAMPLE_BY_ID.plumber;
const only = (process.env.QA_PROVIDER || "").trim();
const providers = only ? [only] : ["xai", "meta"];

function usable(name) {
  const value = process.env[name] || "";
  if (!value) return { ok: false, reason: `${name} is not set` };
  if (value.includes("*")) return { ok: false, reason: `${name} is masked in this environment` };
  return { ok: true };
}

async function runProvider(provider) {
  const keyName = provider === "meta" ? "META_MODEL_API_KEY" : "XAI_API_KEY";
  const gate = usable(keyName);
  if (!gate.ok) {
    return { provider, skipped: true, reason: gate.reason, rows: [], summary: null };
  }
  const rows = [];
  const queue = [...QUESTIONS];
  const workers = Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const question = queue.shift();
      const started = Date.now();
      try {
        const out = await answerWithProvider({ provider, kit, message: question.q, history: [] });
        const scored = scoreReply(question, out.reply);
        rows.push({ ...scored, provider: out.provider, model: out.model, latencyMs: out.latencyMs, error: null });
      } catch (e) {
        const scored = scoreReply(question, "");
        rows.push({
          ...scored,
          provider,
          model: null,
          latencyMs: Date.now() - started,
          error: String(e?.message || e).replace(/Bearer\s+\S+/gi, "Bearer [redacted]").slice(0, 180),
        });
      }
    }
  });
  await Promise.all(workers);
  const order = new Map(QUESTIONS.map((q, i) => [q.id, i]));
  rows.sort((a, b) => order.get(a.id) - order.get(b.id));
  return { provider, skipped: false, reason: null, model: rows.find((row) => row.model)?.model || null, rows, summary: summarize(rows) };
}

function pct(rate) {
  if (rate == null || Number.isNaN(rate)) return "n/a";
  return `${Math.round(rate * 1000) / 10}%`;
}

function markdown(report) {
  const lines = [
    "# Assistant QA report",
    "",
    `Ran ${report.questionCount} visitor questions against the fictional Harbor Lane Plumbing example profile.`,
    `Generated ${report.generatedAt}.`,
    "",
    "Scores are 0 or 1 per answer: grounded in the example profile, no invented price or phone, and a short plain tone. Latency is the provider call.",
    "",
  ];
  for (const result of report.providers) {
    lines.push(`## ${result.provider}`);
    lines.push("");
    if (result.skipped) {
      lines.push(`Skipped: ${result.reason}.`);
      lines.push("");
      continue;
    }
    const s = result.summary;
    lines.push(`Model: ${result.model}`);
    lines.push("");
    lines.push(`| Measure | Result |`);
    lines.push(`| --- | --- |`);
    lines.push(`| Answers | ${s.count} |`);
    lines.push(`| Grounded | ${pct(s.groundedRate)} |`);
    lines.push(`| No invented facts | ${pct(s.noHallucinationRate)} |`);
    lines.push(`| Tone | ${pct(s.toneRate)} |`);
    lines.push(`| Errors | ${s.errors} |`);
    lines.push(`| Latency median | ${s.latencyMs.median} ms |`);
    lines.push(`| Latency p95 | ${s.latencyMs.p95} ms |`);
    lines.push(`| Latency mean | ${s.latencyMs.mean} ms |`);
    lines.push("");
    lines.push("| Question | Grounded | No invented facts | Tone | ms |");
    lines.push("| --- | --- | --- | --- | --- |");
    for (const row of result.rows) {
      const label = row.error ? `${row.question} (error)` : row.question;
      lines.push(`| ${label.replace(/\|/g, "/")} | ${row.grounded} | ${row.noHallucination} | ${row.tone} | ${row.latencyMs} |`);
    }
    lines.push("");
    lines.push("<details><summary>Replies</summary>");
    lines.push("");
    for (const row of result.rows) {
      lines.push(`**${row.id}.** ${row.question}`);
      lines.push("");
      lines.push(row.error ? `Error: ${row.error}` : row.reply || "(empty)");
      lines.push("");
    }
    lines.push("</details>");
    lines.push("");
  }
  return lines.join("\n");
}

const results = [];
for (const provider of providers) results.push(await runProvider(provider));

const report = {
  generatedAt: new Date().toISOString(),
  sample: "Harbor Lane Plumbing (fictional example)",
  questionCount: QUESTIONS.length,
  providers: results,
};

const secrets = [process.env.XAI_API_KEY, process.env.META_MODEL_API_KEY].filter((v) => v && v.length >= 8 && !v.includes("*"));
let md = markdown(report);
let json = JSON.stringify(report, null, 2);
for (const secret of secrets) {
  md = md.split(secret).join("[redacted]");
  json = json.split(secret).join("[redacted]");
}

mkdirSync("qa-reports", { recursive: true });
writeFileSync("qa-reports/assistants.md", md);
writeFileSync("qa-reports/assistants.json", json);
for (const result of results) {
  if (result.skipped) console.log(`${result.provider}: skipped (${result.reason})`);
  else console.log(`${result.provider}: grounded ${pct(result.summary.groundedRate)} no-invented ${pct(result.summary.noHallucinationRate)} tone ${pct(result.summary.toneRate)} median ${result.summary.latencyMs.median}ms errors ${result.summary.errors}`);
}
