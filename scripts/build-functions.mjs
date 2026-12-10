// Bundle the deploy-engine function sources (functions-src/) into single-file
// Netlify Functions (functions/), matching the repo's existing pattern
// (go.mjs / go-stats.mjs / stripe-webhook.mjs are committed bundles).
// Run: npm install && npm run build:functions
import { build } from "esbuild";
import { mkdir } from "node:fs/promises";

const entries = ["deploy-generate", "deploy-generate-background", "deploy-status", "deploy-chat", "deploy-kit", "deploy-preview", "deploy-checkout", "deploy-checkout-status", "deploy-download", "deploy-demo-chat", "deploy-demo-kit", "deploy-qa", "stripe-webhook"];
await mkdir("functions", { recursive: true });
for (const name of entries) {
  await build({
    entryPoints: [`functions-src/${name}.mjs`],
    outfile: `functions/${name}.mjs`,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node20",
    logLevel: "info",
  });
}
console.log("built:", entries.map((n) => `functions/${n}.mjs`).join(", "));
