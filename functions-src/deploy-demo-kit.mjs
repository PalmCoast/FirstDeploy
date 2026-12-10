// GET /api/deploy/demo-kit/:industry
// Public greeting fields for an example assistant. No system prompt, no contact send.
import { EXAMPLE_BY_ID, publicExampleKit } from "./deploy/examples.mjs";

const JSON_H = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "public, max-age=300",
  "x-robots-tag": "noindex, nofollow",
};

export default async (req, context) => {
  if (req.method !== "GET") {
    return new Response(JSON.stringify({ error: "Method not allowed.", code: "method" }), { status: 405, headers: JSON_H });
  }
  const industry = String(context?.params?.industry || new URL(req.url).pathname.split("/").pop() || "");
  const kit = EXAMPLE_BY_ID[industry];
  if (!kit) {
    return new Response(JSON.stringify({ error: "Unknown example.", code: "not_found" }), { status: 404, headers: JSON_H });
  }
  return Response.json(publicExampleKit(kit), { headers: JSON_H });
};

export const config = { path: "/api/deploy/demo-kit/:industry", method: ["GET"] };
