// Screenshot each generated preview with the chat widget open and one demo
// question answered. Uses playwright-core with the system Chrome.
//   npm run test:live && npm run harness (separate terminal) && npm run shots
// CHROME_PATH / PORT / HARNESS_URL env overrides supported.
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const base = process.env.HARNESS_URL || `http://localhost:${process.env.PORT || 8791}`;
const kits = [];
for (const f of await readdir("deploy-test-results").catch(() => [])) {
  if (!f.endsWith(".json") || f === "summary.json") continue;
  const kit = JSON.parse(await readFile(`deploy-test-results/${f}`, "utf8"));
  if (kit.id) kits.push(kit);
}
if (!kits.length) { console.error("no kits in deploy-test-results — run npm run test:live first"); process.exit(1); }

await mkdir("deploy-test-results/screenshots", { recursive: true });
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/google-chrome",
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const transcript = [];

for (const kit of kits) {
  const slug = kit.id.replace(/^dk_/, "");
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  try {
    await page.goto(`${base}/deploy/preview/${kit.id}`, { waitUntil: "networkidle", timeout: 30_000 });
    // Open the widget.
    await page.getByRole("button", { name: "Chat" }).click({ timeout: 10_000 });
    await page.waitForTimeout(1200);
    // Ask the first demo question (or a grounded hours question).
    const question = kit.demoQuestions?.[0] || "What are your hours?";
    const chip = page.locator("button.fd-demo-q", { hasText: question }).first();
    if (await chip.count()) await chip.click();
    else {
      await page.getByPlaceholder(/Ask about/).fill(question);
      await page.getByRole("button", { name: "Send" }).click();
    }
    // Wait for the pending bubble ("…") to be replaced by a real reply.
    await page.waitForFunction(
      () => [...document.querySelectorAll("section[aria-label] div")].some((d) => d.textContent && d.textContent.trim().length > 12 && d.textContent.trim() !== "…"),
      null,
      { timeout: 30_000 }
    ).catch(() => {});
    await page.waitForTimeout(600);
    const panelText = await page.locator('section[aria-label="Business chat assistant"]').innerText().catch(() => "");
    const out = `deploy-test-results/screenshots/${slug}.png`;
    await page.screenshot({ path: out, fullPage: false });
    transcript.push({ slug, id: kit.id, question, panel: panelText.slice(0, 800), screenshot: out });
    console.log("shot", out);
  } catch (e) {
    transcript.push({ slug, id: kit.id, error: String(e?.message || e).slice(0, 200) });
    console.log("ERR", slug, String(e?.message || e).slice(0, 160));
    await page.screenshot({ path: `deploy-test-results/screenshots/${slug}-error.png` }).catch(() => {});
  } finally {
    await page.close();
  }
}
await browser.close();
await writeFile("deploy-test-results/screenshots/transcript.json", JSON.stringify(transcript, null, 2) + "\n");
console.log("transcript -> deploy-test-results/screenshots/transcript.json");
