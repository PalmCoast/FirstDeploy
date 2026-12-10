// Local harness: serves the real preview page + widget + chat logic from the
// generated kits in deploy-test-results/, without Netlify/Blobs.
//   npm run test:live   (generate kits first)
//   npm run harness     (http://localhost:8791)
import { createServer } from "node:http";
import { readFile, readdir } from "node:fs/promises";
import { answerChatDeterministic, renderPreviewHtml } from "../functions-src/deploy/shared.mjs";
import { answerWithLlm, xaiConfig } from "../functions-src/deploy/llm.mjs";

const cfg = xaiConfig();
const kits = new Map();
for (const f of await readdir("deploy-test-results").catch(() => [])) {
  if (!f.endsWith(".json") || f === "summary.json") continue;
  try {
    const kit = JSON.parse(await readFile(`deploy-test-results/${f}`, "utf8"));
    if (kit.id) kits.set(kit.id, kit);
  } catch {}
}
console.log(`harness: ${kits.size} kit(s) loaded${cfg.apiKey ? `, LLM ${cfg.model}` : ", deterministic chat"}`);

const json = (res, status, obj) => {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "access-control-allow-origin": "*" });
  res.end(JSON.stringify(obj));
};

createServer(async (req, res) => {
  const u = new URL(req.url, "http://localhost");
  try {
    if (u.pathname === "/assets/deploy-widget.js") {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" });
      return res.end(await readFile("site/assets/deploy-widget.js", "utf8"));
    }
    const preview = /^\/deploy\/preview\/([A-Za-z0-9_-]+)$/.exec(u.pathname);
    if (preview) {
      const kit = kits.get(preview[1]);
      if (!kit) { res.writeHead(404); return res.end("kit not found"); }
      res.writeHead(200, { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex, nofollow" });
      return res.end(renderPreviewHtml(kit));
    }
    const kitApi = /^\/api\/deploy\/kit\/([A-Za-z0-9_-]+)$/.exec(u.pathname);
    if (kitApi) {
      const kit = kits.get(kitApi[1]);
      return kit ? json(res, 200, kit) : json(res, 404, { error: "Kit not found." });
    }
    if (u.pathname === "/api/deploy/chat" && req.method === "POST") {
      let body = "";
      for await (const chunk of req) {
        body += chunk;
        if (body.length > 16_384) return json(res, 413, { error: "too large" });
      }
      const { id, message, history } = JSON.parse(body || "{}");
      const kit = kits.get(String(id || ""));
      if (!kit) return json(res, 404, { error: "Kit not found." });
      if (cfg.apiKey) {
        try {
          const reply = await answerWithLlm({ kit, message: String(message || ""), history: Array.isArray(history) ? history : [], cfg });
          return json(res, 200, { reply, mode: "llm", sources: [] });
        } catch {}
      }
      const { reply, sources } = answerChatDeterministic(kit, String(message || ""));
      return json(res, 200, { reply, mode: "grounded", sources });
    }
    if (u.pathname === "/") {
      const links = [...kits.values()].map((k) => `<li><a href="/deploy/preview/${k.id}">${k.id} — ${k.profile?.name || ""}</a></li>`).join("");
      res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
      return res.end(`<!doctype html><h1 style="font-family:system-ui">Preview harness</h1><ul>${links}</ul>`);
    }
    res.writeHead(404);
    res.end("not found");
  } catch (e) {
    json(res, 500, { error: String(e?.message || e).slice(0, 160) });
  }
}).listen(Number(process.env.PORT || 8791), () => console.log("http://localhost:" + (process.env.PORT || 8791)));
