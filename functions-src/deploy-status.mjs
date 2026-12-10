// GET /api/deploy/status/:jobId  ->  { jobId, status: "pending"|"done"|"error", ... }
// Poll target for async generation (round 9). Done payloads include the kit
// and preview URL; error payloads carry code (incl. 422 site_unreadable
// details: needs/missing/found) and a human-readable message.
import { getStore } from "@netlify/blobs";
import { describeJobStatus, jobKey } from "./deploy/shared.mjs";

const JSON_H = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-robots-tag": "noindex, nofollow",
  "access-control-allow-origin": "*",
};

export default async (req, context) => {
  const jobId = String(context?.params?.jobId || context?.params?.id || new URL(req.url).pathname.split("/").pop() || "");
  if (!/^job_[A-Za-z0-9_-]+$/.test(jobId))
    return new Response(JSON.stringify({ error: "Invalid job id.", code: "bad_id", status: "error" }), { status: 400, headers: JSON_H });
  try {
    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const record = await kits.get(jobKey(jobId), { type: "json" });
    const payload = { jobId, ...describeJobStatus(record) };
    const httpStatus = payload.status === "error" && payload.code === "job_not_found" ? 404 : 200;
    return new Response(JSON.stringify(payload), { status: httpStatus, headers: JSON_H });
  } catch (e) {
    console.error("deploy-status:", String(e?.message || e).slice(0, 200));
    return new Response(JSON.stringify({ jobId, status: "error", code: "internal", error: "Status unavailable right now." }), { status: 500, headers: JSON_H });
  }
};

export const config = { path: "/api/deploy/status/:jobId", method: ["GET"] };
