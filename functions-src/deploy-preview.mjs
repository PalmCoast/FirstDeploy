// GET /deploy/preview/:id  ->  internal preview page (chat widget + kit summary). Noindex, unlisted.
import { getStore } from "@netlify/blobs";
import { esc, renderPreviewHtml } from "./deploy/shared.mjs";

const HEADERS = {
  "content-type": "text/html; charset=utf-8",
  "cache-control": "no-store, max-age=0",
  "x-robots-tag": "noindex, nofollow",
};

export default async (req, context) => {
  const id = String(context?.params?.id || new URL(req.url).pathname.split("/").pop() || "");
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) return new Response("Invalid preview id.", { status: 400, headers: HEADERS });
  try {
    const kits = getStore({ name: "deploy-kits", consistency: "strong" });
    const kit = await kits.get(id, { type: "json" });
    if (!kit)
      return new Response(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview not found | First Deploy</title><meta name="robots" content="noindex, nofollow"></head><body style="font-family:system-ui;background:#020617;color:#f8fafc;padding:3rem"><h1>Preview not found</h1><p>This preview link is invalid or has expired.</p></body></html>`,
        { status: 404, headers: HEADERS }
      );
    return new Response(renderPreviewHtml(kit), { status: 200, headers: HEADERS });
  } catch (e) {
    console.error("deploy-preview:", String(e?.message || e).slice(0, 200));
    return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Preview unavailable</title></head><body style="font-family:system-ui;background:#020617;color:#f8fafc;padding:3rem"><h1>Preview unavailable</h1><p>Please try again in a moment.</p></body></html>`, { status: 500, headers: HEADERS });
  }
};

export const config = { path: "/deploy/preview/:id", method: ["GET"] };
