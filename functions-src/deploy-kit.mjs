// GET /api/deploy/kit/:id  ->  stored kit JSON (public read; kits derive from public websites).
import { getStore } from "@netlify/blobs";

const JSON_H = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-robots-tag": "noindex, nofollow",
  "access-control-allow-origin": "*",
};

export default async (req, context) => {
  const id = String(context?.params?.id || new URL(req.url).pathname.split("/").pop() || "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id))
    return new Response(JSON.stringify({ error: "Invalid kit id.", code: "bad_id" }), { status: 400, headers: JSON_H });
  try {
    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const kit = await kits.get(id, { type: "json" });
    if (!kit) return new Response(JSON.stringify({ error: "Kit not found.", code: "kit_not_found" }), { status: 404, headers: JSON_H });
    return Response.json(kit, { headers: JSON_H });
  } catch (e) {
    console.error("deploy-kit:", String(e?.message || e).slice(0, 200));
    return new Response(JSON.stringify({ error: "Kit unavailable right now.", code: "internal" }), { status: 500, headers: JSON_H });
  }
};

export const config = { path: "/api/deploy/kit/:id", method: ["GET"] };
