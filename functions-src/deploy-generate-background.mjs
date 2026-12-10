// Background function (filename suffix "-background"): runs outside the
// ~30s sync gateway limit. Invoked by deploy-generate with { jobId } and an
// x-job-token header matching the pending job record in Blobs. Writes stage
// updates while running, then the final done/error job record (incl. kit).
import { getStore } from "@netlify/blobs";
import { jobKey, runGeneration, validateBusinessUrl } from "./deploy/shared.mjs";
import { generateKitWithLlm, xaiConfig } from "./deploy/llm.mjs";

export default async (req) => {
  try {
    let jobId = "";
    try {
      jobId = String((await req.json())?.jobId || "");
    } catch {}
    if (!/^job_[A-Za-z0-9_-]+$/.test(jobId)) return new Response("bad job", { status: 400 });

    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const record = await kits.get(jobKey(jobId), { type: "json" });
    const token = req.headers.get("x-job-token") || "";
    if (!record || !record.token || token !== record.token) return new Response("unauthorized", { status: 401 });

    const url = validateBusinessUrl(record.url);
    const cfg = xaiConfig();
    const onStage = async (stage) => {
      try {
        await kits.setJSON(jobKey(jobId), { ...record, stage });
      } catch {}
    };
    try {
      const { kit, timings } = await runGeneration({ url, store: kits, onStage, llmFn: generateKitWithLlm, llmCfg: cfg });
      await kits.setJSON(jobKey(jobId), { ...record, status: "done", id: kit.id, previewUrl: `/deploy/preview/${kit.id}`, timings, kit, ts: Date.now() });
    } catch (e) {
      console.error(`deploy-generate-background: job ${jobId} failed code=${e?.code || "internal"} ${String(e?.message || e).slice(0, 160)}`);
      await kits
        .setJSON(jobKey(jobId), { ...record, status: "error", code: e?.code || "internal", error: e?.message || "Generation failed.", needs: e?.needs, missing: e?.missing, found: e?.found, ts: Date.now() })
        .catch(() => {});
    }
    return Response.json({ ok: true }, { status: 202 });
  } catch (e) {
    console.error("deploy-generate-background:", String(e?.message || e).slice(0, 200));
    return new Response("error", { status: 500 });
  }
};
